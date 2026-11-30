"use client";
import { useEffect, useState } from "react";

// Staging uses distinct counter colors instead of taking space away from the controls.
export default function StagingEnvironment() {
  const [staging, setStaging] = useState(process.env.NEXT_PUBLIC_IS_STAGING === "true");
  useEffect(() => {
    // "staging" must be a whole hostname part (e.g. "staging.example.de", "app-staging.vercel.app").
    const resolved = process.env.NEXT_PUBLIC_IS_STAGING === "true"
      || /(^|[.-])staging([.-]|$)/.test(location.hostname) || location.hostname === "localhost";
    document.documentElement.dataset.environment = resolved ? "staging" : "production";
    setStaging(resolved);
  }, []);
  return <span className="sr-only" role="status">{staging ? "Staging · Testumgebung" : ""}</span>;
}
