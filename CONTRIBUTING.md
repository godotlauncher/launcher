<a id="contributors-guidelines"></a><a id="toc"></a>

# Contributing to Godot Launcher

<a id="need-help"></a><a id="thank-you"></a>

Explore [ways to contribute](https://godotlauncher.org/contribute/) or ask a question on [Discord](https://discord.gg/Ju9jkFJGvz). Our [code of conduct](CODE_OF_CONDUCT.md) applies to all contributions.

[Report security vulnerabilities privately](SECURITY.md). Keep details out of public issues and pull requests.

<a id="reporting-bugs"></a><a id="proposing-features"></a>

## Bugs and feature requests

Search [open and closed issues](https://github.com/godotlauncher/launcher/issues?q=is%3Aissue) first. Open a separate issue for each bug or feature.

- [Report a bug](https://github.com/godotlauncher/launcher/issues/new?template=bug_report.yaml) you can reproduce on the [latest release](https://godotlauncher.org/download/). Include your operating system, launcher version, steps to reproduce, what you expected and what happened. For a regression, mention the last version that worked.
- [Suggest a feature](https://github.com/godotlauncher/launcher/issues/new?template=feature_request.yaml) by describing what you want to do, where you get stuck and how the launcher could help. Discuss new features and larger changes before you start coding.

A feature request starts a public discussion. It does not guarantee a place on the roadmap or in a release. Maintainers may also plan work without a public issue.

## Contributing translations

Follow the [translation guide](https://docs.godotlauncher.org/contributing/translations/) to suggest a correction, update a translation or add a language. Translations use the same [MIT licence](LICENSE.txt) as Godot Launcher.

<a id="pull-request-guidelines"></a><a id="keep-prs-simple-and-focused"></a>

## Contributing pull requests

Keep each pull request focused on one change. Describe the problem, your solution and how you tested it. Link the relevant issue, for example `Fixes #123`, and include screenshots when they help explain a visual change.

<a id="ai-assisted-contributions"></a>

AI-assisted contributions are welcome. You remain responsible for understanding, reviewing, adapting, testing and maintaining what you submit. Read the [AI-Assisted Contributions Policy](AI_POLICY.md).

### Local development and dependencies

Fork the repository, clone your fork and create a branch from `main`. Follow the [local development instructions](README.md#local-development) to install dependencies and start Godot Launcher.

Use `npm ci` for a clean install or after switching branches. Use `npm install` only for intentional dependency changes. Leave out changes to `package-lock.json` caused solely by platform-specific optional dependencies.

<a id="documentation-and-comments"></a>

### Code formatting and structure

- Follow the existing project structure and explain complex logic in comments.
- Add new user-facing text to every language under [`locales/`](locales/).
- Update the [documentation](https://github.com/godotlauncher/launcher-docs) when user-facing behaviour changes.

## Testing your changes

Add unit tests for changes to application logic. For changes to user interactions, test the workflow in Electron and consider adding a Playwright test.

| Command | Purpose |
| --- | --- |
| `npm run format` | Format files with Biome. Review the diff before committing. |
| `npm run lint` | Check formatting and lint rules with Biome. |
| `npm run build:sources` | Build the renderer and Electron sources. |
| `npm run test:unit` | Run the unit tests. |
| `npm run test:integration` | Run the integration tests, including file storage and local socket checks. |
| `npm run test:e2e` | Run the Playwright tests in Electron. |

### Testing distribution packages

Build packages on the target operating system. Each command builds all configured architectures and package formats without publishing them.

| System | Command | Result |
| --- | --- | --- |
| Windows | `npm run dist:win` | Builds and tests the native Git askpass helper, then creates unsigned installers. |
| macOS | `npm run dist:mac -- -c.mac.identity=null` | Builds packages for local testing without Developer ID signing or notarisation. |
| Linux | `npm run dist:linux` | Creates AppImage, deb and rpm packages. |

On Windows, install Visual Studio 2019 or later with the **Desktop development with C++** workload and MSVC ARM64 build tools. Use a Developer PowerShell or Developer Command Prompt so `msbuild` is on `PATH`.

<a id="writing-good-commit-messages"></a><a id="keeping-your-branch-updated"></a>

## Commits and branch updates

Use [Conventional Commits](https://www.conventionalcommits.org/). Write a short imperative subject, ideally under 72 characters, such as `fix: handle custom project paths`. Add a scope when it helps and explain the reason for the change in the body.

Before submitting, rebase your branch on the latest `main` from [godotlauncher/launcher](https://github.com/godotlauncher/launcher) and squash related commits. Open the pull request against `main`.
