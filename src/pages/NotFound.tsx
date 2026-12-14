import { useLocation } from "react-router-dom";
import { useEffect, useState } from "react";
import { getFrappeApp } from "../lib/frappe";

const INTERNAL_SPA_PREFIXES = new Set([
  "",
  "my-day",
  "desktop",
  "dashboard",
  "workspace",
  "doctype",
  "reports",
  "page",
  "files",
  "banking",
  "login",
]);

const NotFound = () => {
  const location = useLocation();
  const [checkingBackendRoute, setCheckingBackendRoute] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const firstSegment =
      location.pathname.replace(/^\/+/, "").split("/")[0]?.toLowerCase() ?? "";
    const shouldProbeFrappeWww =
      Boolean(firstSegment) && !INTERNAL_SPA_PREFIXES.has(firstSegment);

    if (!shouldProbeFrappeWww) {
      setCheckingBackendRoute(false);
      console.error(
        "404 Error: User attempted to access non-existent route:",
        location.pathname
      );
      return;
    }

    const probe = async () => {
      try {
        let baseUrl = "";
        try {
          baseUrl = getFrappeApp().getBaseUrl().replace(/\/$/, "");
        } catch {
          baseUrl = "";
        }
        const target = `${baseUrl}${location.pathname}${location.search}${location.hash}`;
        const res = await fetch(`${baseUrl}${location.pathname}`, {
          method: "HEAD",
          credentials: "include",
          redirect: "manual",
        });
        const pageName = (res.headers.get("x-page-name") || "").toLowerCase();
        const contentType = res.headers.get("content-type") || "";
        if (
          !cancelled &&
          res.status === 200 &&
          pageName &&
          pageName !== "404" &&
          contentType.includes("text/html")
        ) {
          window.location.replace(target);
          return;
        }
      } catch {
        // Fall through to 404 UI
      }

      if (!cancelled) {
        setCheckingBackendRoute(false);
        console.error(
          "404 Error: User attempted to access non-existent route:",
          location.pathname
        );
      }
    };

    void probe();
    return () => {
      cancelled = true;
    };
  }, [location.pathname, location.search, location.hash]);

  if (checkingBackendRoute) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-muted">
        <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-primary" />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-muted">
      <div className="text-center">
        <h1 className="text-4xl font-bold mb-4">404</h1>
        <p className="text-xl text-muted-foreground mb-4">Oops! Page not found</p>
        <a href="/" className="text-primary hover:text-primary/80 underline">
          Return to Home
        </a>
      </div>
    </div>
  );
};

export default NotFound;
