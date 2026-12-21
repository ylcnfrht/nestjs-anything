# Security

## Recordings contain real traffic

`nestjs-anything record` stores full requests and responses, including headers (`Authorization`, `Cookie`) and bodies. Treat recording files like credentials:

- Record against a test environment with **synthetic data**, never production users.
- Use throwaway tokens and rotate any credential that ended up in a recording.
- Review a recording before committing it; keep it out of public repositories when in doubt.
- Do not paste recordings into issues. Reduce them to a minimal synthetic case.

`port` copies recorded cases into the agent task, so the same applies to generated tasks.

## Supported versions

Security fixes go into the latest released version.

## Reporting a vulnerability

Please do not open a public issue. Report it privately through GitHub: **Security → Report a vulnerability** on [ylcnfrht/nestjs-anything](https://github.com/ylcnfrht/nestjs-anything/security/advisories/new). Include the affected version, steps to reproduce and the impact. You will get a reply as soon as possible, and credit in the advisory if you want it.
