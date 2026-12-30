# Security

NovaRipple is a local simulator. The web app stores projects in the browser. The MCP server accepts project data and returns simulation results. It does not place orders or change external systems.

## Reporting

Report suspected vulnerabilities privately to the maintainer through GitHub security advisories on [milad32730/novaripple](https://github.com/milad32730/novaripple). Please do not open a public issue for an unfixed vulnerability.

## Scope notes

- Imported text is rendered as text.
- CSV exports neutralize spreadsheet formula injection in text cells.
- JSON import rejects prototype-pollution keys.
- Uploaded files are limited to 10 MB.
