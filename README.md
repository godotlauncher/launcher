<picture>
  <source media="(prefers-color-scheme: dark)" srcset="main/assets/splashscreen/logo-dark.svg">
  <img align="right" width="48" height="48" src="main/assets/splashscreen/logo-light.svg" alt="">
</picture>

# Godot Launcher

**The companion app for Godot Engine**<br>
Free and open source for Windows, macOS and Linux.

<a id="how-to-get-godot-launcher"></a><a id="documentation"></a>

[Download](https://godotlauncher.org/download/) | [Documentation](https://docs.godotlauncher.org/) | [Release notes](https://github.com/godotlauncher/launcher/releases) | [Community](https://godotlauncher.org/community/)

<a id="features"></a><a id="godot-version-management"></a><a id="effortless-godot-version-management"></a><a id="per-project-editor-settings"></a>

Manage your Godot versions and projects in one place. Try a new Godot release in a prototype while your game stays on the version it shipped with. Open either project from the launcher and Godot uses that project's editor version and [preferences](https://docs.godotlauncher.org/editors/editor-settings/).

Godot Launcher is designed for Godot 4.0 and later. It is independent of the Godot Engine project and the Godot Foundation.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/animations/create-project/create-project-anim_dark.gif">
  <source media="(prefers-color-scheme: light)" srcset="docs/animations/create-project/create-project-anim_light.gif">
  <img alt="Creating a Godot project with Git and Visual Studio Code" src="docs/animations/create-project/create-project-anim_light.gif">
</picture>

<a id="quick-project-setup-with-git-and-code-editors"></a><a id="project-setup-with-git-and-code-editors"></a><a id="cross-platform-availability"></a>

## Get started

1. [Install Godot Launcher](https://docs.godotlauncher.org/getting-started/installation/) and open **Projects**.
2. [Create a project](https://docs.godotlauncher.org/getting-started/create-project/), [add a local project](https://docs.godotlauncher.org/getting-started/add-existing-project/) or [import from Git](https://docs.godotlauncher.org/getting-started/import-git-repository/).
3. <a id="custom-editor-support"></a>Choose an installed Godot editor, including a [registered custom build](https://docs.godotlauncher.org/editors/custom-editors/), or download an official release during setup.

<a id="quick-edit-from-system-tray"></a>

To reopen a project, select **Edit in Godot** on its card. Where available, the [system tray](https://docs.godotlauncher.org/settings/system-tray/) also lets you open pinned and recent projects.

<a id="community"></a><a id="feature-proposals"></a>

## Support

Ask a question on [Discord](https://discord.gg/Ju9jkFJGvz) or try the [troubleshooting guide](https://docs.godotlauncher.org/troubleshooting/).

Search [existing issues](https://github.com/godotlauncher/launcher/issues?q=is%3Aissue) before you [report a bug](https://github.com/godotlauncher/launcher/issues/new?template=bug_report.yaml) or [suggest a feature](https://github.com/godotlauncher/launcher/issues/new?template=feature_request.yaml). [Report security vulnerabilities privately](SECURITY.md).

## Contributing

You can [contribute code](CONTRIBUTING.md), [translate Godot Launcher](https://docs.godotlauncher.org/contributing/translations/) or [improve the documentation](https://github.com/godotlauncher/launcher-docs). If you use AI tools, follow the [AI-Assisted Contributions Policy](AI_POLICY.md).

### Local development

Clone the repository. Use Node.js **24.15.0 or later** and the npm version specified by `packageManager` in [package.json](package.json). From the repository root, install the dependencies and start the Electron app.

```sh
npm ci
npm run dev
```

See the contribution guide for [dependency updates](CONTRIBUTING.md#local-development-and-dependencies) and [testing](CONTRIBUTING.md#testing-your-changes).

<a id="versioning"></a><a id="automatic-updates"></a>

## Releases

Godot Launcher follows [Semantic Versioning](https://semver.org/). Read the [changelog](CHANGELOG.md) or learn how to [update Godot Launcher](https://docs.godotlauncher.org/settings/updates/).

### Code signing policy

[SignPath.io](https://signpath.io/) provides free code signing for Windows releases with a certificate from the [SignPath Foundation](https://signpath.org/).

macOS releases are signed with a Developer ID Application certificate issued to Mario DEBONO and notarised by Apple.

<a id="free-and-open-source"></a><a id="license"></a>

## Licence

Godot Launcher uses the [MIT licence](LICENSE.txt). The logo by Jean Paul Grech is licensed under [CC BY 4.0](LOGO_LICENSE.txt). See [COPYRIGHT.txt](COPYRIGHT.txt) for third-party licences.
