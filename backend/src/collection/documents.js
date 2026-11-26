import { lookup } from "node:dns/promises";
import { Agent } from "undici";
import ipaddr from "ipaddr.js";
import * as cheerio from "cheerio";
import TurndownService from "turndown";
import { gfm } from "turndown-plugin-gfm";
import { config } from "./config.js";
import { firecrawl } from "./providers.js";
import { retrievalQueue } from "./queues.js";
import { hash } from "./cache.js";

export function publicAddress(address) {
  if (!ipaddr.isValid(address)) return false;

  let parsed = ipaddr.parse(address);

  if (
    parsed.kind() === "ipv6" &&
    parsed.isIPv4MappedAddress()
  ) {
    parsed = parsed.toIPv4Address();
  }

  return parsed.range() === "unicast";
}

export function canonicalUrl(value, base) {
  try {
    const url = new URL(value, base);

    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password
    ) {
      return null;
    }

    if (url.port && !["80", "443"].includes(url.port)) {
      return null;
    }

    const hostname = url.hostname.replace(/^\[|\]$/g, "");

    if (
      ipaddr.isValid(hostname) &&
      !publicAddress(hostname)
    ) {
      return null;
    }

    if (
      hostname === "localhost" ||
      hostname.endsWith(".localhost") ||
      !hostname.includes(".")
    ) {
      return null;
    }

    url.hash = "";
    return url.href;
  } catch {
    return null;
  }
}

const turndown = new TurndownService({
  headingStyle: "atx",
  codeBlockStyle: "fenced",
});

turndown.use(gfm);

export function parseHtml(html, url) {
  const $ = cheerio.load(html);
  const structured = [];

  $('script[type="application/ld+json"]').each(
    (_, element) => {
      try {
        structured.push(
          JSON.parse($(element).text()),
        );
      } catch {
        // The original markup remains available in rawHtml.
      }
    },
  );

  const links = [
    ...new Set(
      $("a[href]")
        .map((_, element) =>
          canonicalUrl($(element).attr("href"), url),
        )
        .get()
        .filter(Boolean),
    ),
  ];

  const dynamic =
    $('script:not([type="application/ld+json"]), iframe')
      .length > 0;

  const title = $("title").text().trim();

  $("script, style, template").remove();

  const markdown = turndown.turndown(
    $("body").html() ?? $.html(),
  );

  return {
    title,
    markdown,
    structured,
    links,
    dynamic,
  };
}

async function directDocument(initialUrl, previous) {
  const dispatcher = new Agent({
    connect: {
      lookup(hostname, options, callback) {
        lookup(hostname, { all: true }).then(
          (addresses) => {
            if (
              !addresses.length ||
              addresses.some(
                (item) => !publicAddress(item.address),
              )
            ) {
              callback(
                new Error(
                  "Target resolves to a non-public address",
                ),
              );
              return;
            }

            if (options.all) {
              callback(null, addresses);
            } else {
              callback(
                null,
                addresses[0].address,
                addresses[0].family,
              );
            }
          },
          callback,
        );
      },
    },
  });

  try {
    let url = initialUrl;

    for (let redirect = 0; redirect < 6; redirect++) {
      if (!canonicalUrl(url)) {
        throw new Error("Invalid target URL");
      }

      const headers = {
        "User-Agent":
          process.env.COLLECTION_USER_AGENT ??
          "GlialinkResearchCollector/1.0",
      };

      if (
        previous?.finalUrl === url &&
        previous.etag
      ) {
        headers["If-None-Match"] = previous.etag;
      } else if (
        previous?.finalUrl === url &&
        previous.lastModified
      ) {
        headers["If-Modified-Since"] =
          previous.lastModified;
      }

      const response = await fetch(url, {
        dispatcher,
        redirect: "manual",
        signal: AbortSignal.timeout(config.httpTimeout),
        headers,
      });

      if (response.status === 304 && previous) {
        await response.body?.cancel();

        return {
          ...previous,
          validatedAt: new Date().toISOString(),
        };
      }

      if (
        [301, 302, 303, 307, 308].includes(response.status)
      ) {
        const target = canonicalUrl(
          response.headers.get("location"),
          url,
        );

        await response.body?.cancel();

        if (!target) {
          throw new Error("Invalid redirect");
        }

        url = target;
        continue;
      }

      if (
        !response.ok ||
        !response.headers
          .get("content-type")
          ?.includes("text/html")
      ) {
        await response.body?.cancel();

        throw new Error(
          "Direct reader requires successful HTML",
        );
      }

      const reader = response.body.getReader();
      const buffers = [];
      let bytes = 0;

      while (true) {
        const part = await reader.read();

        if (part.done) break;

        bytes += part.value.length;

        if (bytes > config.maxBytes) {
          await reader.cancel();

          throw new Error(
            "Document exceeds configured byte safety limit",
          );
        }

        buffers.push(Buffer.from(part.value));
      }

      const html = Buffer.concat(buffers).toString("utf8");
      const parsed = parseHtml(html, url);

      if (
        parsed.dynamic ||
        parsed.markdown.length < 250
      ) {
        throw new Error("Rendered retrieval required");
      }

      return {
        ...parsed,
        rawHtml: html,
        finalUrl: url,
        reader: "http",
        etag: response.headers.get("etag"),
        lastModified:
          response.headers.get("last-modified"),
      };
    }

    throw new Error("Redirect limit reached");
  } finally {
    await dispatcher.close();
  }
}

export async function readDocument(url, cached) {
  const normalized = canonicalUrl(url);

  if (!normalized) {
    throw new Error("Invalid source URL");
  }

  return cached(
    "document-v2",
    {
      url: normalized,
      httpFirst: config.httpFirst,
    },
    config.documentHours * 3600000,
    (previous) =>
      retrievalQueue.add(async () => {
        let document;
        let httpFallback = null;

        if (config.httpFirst) {
          try {
            document = await directDocument(
              normalized,
              previous?.reader === "http"
                ? previous
                : null,
            );
          } catch (error) {
            httpFallback = error.message;
          }
        }

        if (!document) {
          const data = await firecrawl("scrape", {
            url: normalized,
            formats: ["markdown", "links", "rawHtml"],
            onlyMainContent: false,
          });

          const rawHtml = data.rawHtml ?? "";
          const parsed = rawHtml
            ? parseHtml(rawHtml, normalized)
            : null;

          const markdown =
            data.markdown ||
            parsed?.markdown ||
            "";

          if (!markdown.trim()) {
            throw new Error(
              "Source returned no readable text",
            );
          }

          document = {
            title:
              data.metadata?.title ??
              parsed?.title ??
              "",
            markdown,
            rawHtml,
            structured: parsed?.structured ?? [],
            links: [
              ...new Set(
                [
                  ...(data.links ?? []),
                  ...(parsed?.links ?? []),
                ]
                  .map((link) =>
                    canonicalUrl(link, normalized),
                  )
                  .filter(Boolean),
              ),
            ],
            finalUrl:
              data.metadata?.sourceURL ?? normalized,
            reader: "firecrawl",
            httpFallback,
            providerWarnings:
              data.warning ??
              data.warnings ??
              null,
          };
        }

        if (
          Buffer.byteLength(document.markdown) >
          config.maxBytes
        ) {
          throw new Error(
            "Document exceeds configured size limit; source remains unresolved",
          );
        }

        return {
          ...document,
          url: normalized,
          retrievedAt:
            document.retrievedAt ??
            new Date().toISOString(),
          contentHash: hash({
            markdown: document.markdown,
            structured: document.structured,
          }),
        };
      }),
  );
}