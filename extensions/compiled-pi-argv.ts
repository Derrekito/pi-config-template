// Pacman's pi is a compiled binary, so process.argv[1] is "/$bunfs/root/pi",
// which is not a file on disk. While loading, pi-better-harness resolves that
// path, fails, and warns that DefaultResourceLoader.getExtensions() is missing
// even though it exists. With argv[1] blank it uses the class pi hands it.
//
// Blank only while extensions load; restored before any session handler needs it.
// Does nothing on a normal (non-compiled) install. Delete once the harness
// handles compiled pi itself.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
  const entry = process.argv[1];
  if (!entry?.startsWith("/$bunfs/")) return;
  process.argv[1] = "";
  pi.on("session_start", () => {
    if (process.argv[1] === "") process.argv[1] = entry;
  });
}
