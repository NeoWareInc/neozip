# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in neozip-prune, please report it responsibly:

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
- A rebuilt file that is reported as verified but whose bytes differ from the original
- Dependency vulnerabilities with known, exploitable CVEs

### Out of Scope

neozip-prune is a local CLI tool and library that processes files you provide. The following are not security vulnerabilities we will address:

- **Denial of service via large or crafted files** - Inputs that cause high memory use or long processing times. Apply your own size limits and timeouts when processing untrusted input.
- **Theoretical attacks without proof of concept** - Please include a working demonstration.
