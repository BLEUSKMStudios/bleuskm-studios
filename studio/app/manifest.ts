import type { MetadataRoute } from "next";

// Makes the hub installable on phones and computers. Opening the app shows
// the dashboard, or Messages for cast, crew and network members.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/", name: "BLEUSKM Studios", short_name: "BLEUSKM", description: "Messages, call times and production updates from BLEUSKM Studios.",
    start_url: "/", scope: "/", display: "standalone", background_color: "#08080a", theme_color: "#08080a",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [{ name: "Messages", url: "/messages" }, { name: "For you", url: "/messages/for-you" }],
  };
}
