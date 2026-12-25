// Pretend websites for the brand tests: a WordPress agency with a drawn logo, a dark site with a white logo and its own
// paid font, and one that tries to send our server somewhere it shouldn't go.
import http from "node:http";
import { pathToFileURL } from "node:url";

export const PAGES = {
  "bright.test": {
    "/": `<!doctype html><html><head><title>Home | Bright Search</title><meta name="description" content="Bright Search helps dental practices get found on Google.">
      <link rel="stylesheet" href="/theme.css"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;700&family=Lora&display=swap">
      <style>:root{--wp--preset--color--vivid-red:#cf2e2e;--wp--preset--color--vivid-cyan-blue:#0693e3}.has-vivid-red-color{color:var(--wp--preset--color--vivid-red)}.has-vivid-red-background-color{background-color:#cf2e2e}</style></head>
      <body><header class="site-header"><a href="/" class="custom-logo-link"><svg class="logo" viewBox="0 0 220 40" aria-label="Bright Search"><circle cx="20" cy="20" r="16" fill="#0f766e"/><rect x="48" y="12" width="160" height="16" fill="#0f766e"/></svg></a><nav><ul><li><a href="/services">Services</a><ul><li><a href="/services/local-seo">Local SEO</a></li><li><a href="/services/technical">TECHNICAL SEO AUDIT</a></li><li><a href="/services/content/">Content marketing →</a></li><li><a href="/services/all">View all services</a></li></ul></li><li><a href="/about">About us</a></li></ul></nav></header>
      <main><h1>SEO for dental practices</h1><p>We grow local practices with technical SEO, content and reviews.</p><a class="btn btn-primary" href="/contact">Book a call</a>
      <section class="clients"><img class="client-logo" src="/clients/acme-logo.png" alt="Acme logo"></section></main><footer>© Bright Search</footer></body></html>`,
    "/theme.css": `:root{--brand:#0f766e;--accent:#f59e0b;--font:"Manrope",sans-serif}body{font-family:var(--font);color:#1f2937}h1,h2{font-family:"Lora",serif}
      a{color:var(--brand)}.btn-primary{background:var(--brand);color:#fff;border-radius:999px}.badge{background:var(--accent)}.notice{color:#dc2626}`,
  },
  "night.test": {
    "/": `<html><head><title>Night Digital</title><style>:root{--primary:262 83% 58%}body{background:#0b0b12;color:#fff;font-family:"Circular Std",sans-serif}.button{background:hsl(var(--primary));border-radius:2px}</style></head>
      <body><header><a href="https://night.test/"><img src="/img/logo.svg" alt="Night Digital"></a></header><p>Performance SEO.</p><section id="services"><h2>What we do</h2><h3>Link building</h3><h3>Digital PR</h3><h3>Ready to grow?</h3></section></body></html>`,
    "/img/logo.svg": `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><path d="M20 20h80v80h-20v-50l-60 50z" fill="#ffffff"/></svg>`,
  },
};
const TYPES = { svg: "image/svg+xml", css: "text/css" };

export function serve(port = 12114) {
  const seen = [];
  const server = http.createServer((req, res) => {
    const host = req.headers.host.split(":")[0];
    seen.push(`${host}${req.url}`);
    if (host === "sneaky.test") return res.writeHead(302, { location: "http://127.0.0.1:53000/" }).end();
    const body = PAGES[host]?.[req.url];
    if (!body) return res.writeHead(404).end();
    res.writeHead(200, { "content-type": TYPES[req.url.split(".").pop()] ?? "text/html; charset=utf-8" }).end(body);
  });
  return new Promise((ok, no) => server.once("error", no).listen(port, "127.0.0.1", () => ok({ seen, close: () => server.close() })));
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) void serve().then(() => console.log("Pretend websites on 12114"));
