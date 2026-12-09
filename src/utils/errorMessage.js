// Turns a thrown Convex error into text an admin can read.
export function errorMessage(err, fallback = "Something went wrong.") {
    if (typeof err?.data === "string" && err.data) return err.data;
    let msg = typeof err?.message === "string" ? err.message : "";
    msg = msg
        .replace(/^\s*\[CONVEX [^\]]*\]\s*/, "")
        .replace(/^\s*\[Request ID: [^\]]*\]\s*/, "")
        .replace(/^\s*Server Error\s*/, "")
        .replace(/^\s*Uncaught \w*Error:\s*/, "");
    msg = msg.split("\n")[0].trim();
    return msg || fallback;
}
