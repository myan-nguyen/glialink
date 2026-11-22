import { OpportunitySearch } from "../components/OpportunitySearch";
import { SiteHeader } from "../components/SiteHeader";

const opportunityTypes = [
  {
    title: "Jobs",
    description:
      "Research roles, postdoctoral positions, and academic opportunities.",
  },
  {
    title: "Events",
    description:
      "Local networking, research seminars, and university events.",
  },
  {
    title: "CTR funding",
    description:
      "Pilot awards, grants, and support for clinical and translational research.",
  },
];

export default function HomePage() {
  return (
    <>
      <SiteHeader />

      <main className="public-main">
        <section className="hero" aria-labelledby="hero-heading">
          <h1 id="hero-heading">
            the research opportunities that move you forward.
          </h1>

          <p>
            slogan slogan slogan slogan slogan what are we going to display on this page??
          </p>
        </section>

        <OpportunitySearch />

        <section className="about-section" id="about">
          <div className="section-heading">
            <h2>A wider view of what’s available.</h2>
          </div>

          <div className="opportunity-types">
            {opportunityTypes.map((item) => (
              <article className="opportunity-type" key={item.title}>
                <h3>{item.title}</h3>
                <p>{item.description}</p>
              </article>
            ))}
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <span className="wordmark">glialink</span>
        <a href="mailto:hello@glialink.com">Get in touch</a>
      </footer>
    </>
  );
}