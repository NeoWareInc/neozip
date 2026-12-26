# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in neozip-wiki, please report it responsibly:

1. **Do NOT open a public issue** for security vulnerabilities
2. Report security concerns privately to NeoWare Inc.
3. Include as much detail as possible:
   - Description of the vulnerability
   - Steps to reproduce
   - Potential impact
   - Suggested fix (if any)

## Scope

### In Scope

- Remote code execution in the CLI tool or library
- Extraction that writes outside the target directory (path traversal) despite the built-in checks
- An entry, or a fetched original, reported as verified whose bytes do not match its recorded CRC-32 or SHA-256
- Script injection through package content in the browser entry point's returned data (titles, snippets, passages are plain text)
- Dependency vulnerabilities with known, exploitable CVEs

### Out of Scope

neozip-wiki is a local CLI tool and library that processes packages you provide. The following are not security vulnerabilities we will address:

- **Denial of service via large or crafted packages** - Inputs that cause high memory use or long processing times. Apply your own size limits and timeouts when processing untrusted input.
- **Origin URIs** - `origin --fetch` downloads from the URI recorded in the package and checks the bytes against the recorded CRC-32 / SHA-256 and size. Only fetch origins from packages you trust; the check proves the bytes match the package, not that the source is safe.
- **Rendering package markdown** - Portals that render OKF cards or parsed markdown as HTML must sanitize it.
- **Theoretical attacks without proof of concept** - Please include a working demonstration.
