"use server";

import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";

const cookieName = "glialink_demo_admin";

export async function enterDemo() {
  if (process.env.NODE_ENV !== "development") {
    notFound();
  }

  const cookieStore = await cookies();

  cookieStore.set(cookieName, "active", {
    httpOnly: true,
    sameSite: "lax",
    path: "/admin",
    maxAge: 3600,
  });

  redirect("/admin");
}

export async function requireAdmin() {
  if (process.env.NODE_ENV !== "development") {
    notFound();
  }

  const cookieStore = await cookies();

  if (cookieStore.get(cookieName)?.value !== "active") {
    redirect("/admin/login");
  }
}

export async function leaveDemo() {
  const cookieStore = await cookies();

  cookieStore.set(cookieName, "", {
    path: "/admin",
    maxAge: 0,
  });

  redirect("/");
}