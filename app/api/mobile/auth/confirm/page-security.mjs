import { createHash } from "node:crypto";

export const mobileConfirmationReferrerPolicy = "strict-origin";
export const mobileConfirmationStyle = `
  :root { color-scheme: dark; font-family: system-ui, sans-serif; color: #f5f5f5; background: #0b0b0b; }
  body { display: grid; min-height: 100svh; margin: 0; align-items: center; }
  main { width: min(100% - 2rem, 30rem); box-sizing: border-box; margin-inline: auto; padding: clamp(1.25rem, 6vw, 2rem);
    background: #1a1a1a; border: 1px solid #383838; border-radius: 1rem; }
  h1 { margin: 0 0 .75rem; font-size: clamp(1.5rem, 5vw, 2rem); }
  p { margin: 0 0 1.5rem; color: #c2c2c2; line-height: 1.5; }
  button { width: 100%; min-height: 3rem; padding: .75rem; border: 0; border-radius: .75rem;
    background: #c7ff2f; color: #0b0b0b; font: inherit; font-weight: 700; cursor: pointer; }
  button:focus-visible { outline: 2px solid #f5f5f5; outline-offset: 4px; }
`;
const styleHash = createHash("sha256").update(mobileConfirmationStyle).digest("base64");
export const mobileConfirmationPolicy = `default-src 'none'; style-src 'sha256-${styleHash}'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'`;
