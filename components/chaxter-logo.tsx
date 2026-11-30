import Image from "next/image";
import wordmark from "@/public/chaxter-wordmark.png";

// `sizes` must match the rendered CSS width (120px by default, 180px on auth screens) so no larger file is fetched.
export default function ChaxterLogo({ className = "", priority = false, sizes = "120px" }: { className?: string; priority?: boolean; sizes?: string }) {
  return (
    <span className={`chaxter-logo ${className}`}>
      <Image src={wordmark} alt="Chaxter" sizes={sizes} priority={priority} />
    </span>
  );
}
