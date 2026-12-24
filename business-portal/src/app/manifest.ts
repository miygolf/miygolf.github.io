import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  const icons = [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }];
  return {
    id: "/", name: "Business Portal", short_name: "Business", description: "Sales, coaching, stock and accounts in one place.",
    start_url: "/dashboard", scope: "/", display: "standalone", background_color: "#f5f6f8", theme_color: "#14284b", lang: "en", categories: ["business", "finance"],
    icons: [{ ...icons[0]!, purpose: "any" }, { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" }, { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }],
    shortcuts: [{ name: "Add an expense", short_name: "Expense", url: "/expenses?new=expense", icons }, { name: "New sale", short_name: "Sale", url: "/sales/new", icons }, { name: "Drafts (works offline)", short_name: "Drafts", url: "/drafts", icons }],
  };
}
