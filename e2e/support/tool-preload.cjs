// Install discovery stubs before the first window can trigger a system scan.
require('reflect-metadata');
const { GitToolIntegration } = require('../../dist-electron/tool-integration/integrations/git/git-tool.integration.js');
const { GitLfsToolIntegration } = require('../../dist-electron/tool-integration/integrations/git-lfs/git-lfs-tool.integration.js');
const { TerminalAdapterService } = require('../../dist-electron/tool-integration/integrations/terminal/terminal-adapter.service.js');
const { VSCodeIntegration } = require('../../dist-electron/codeEditorIntegration/integrations/vscode/vscodeIntegration.js');
const { VSCodiumIntegration } = require('../../dist-electron/codeEditorIntegration/integrations/vscodium/vscodiumIntegration.js');

for (const provider of [GitToolIntegration, GitLfsToolIntegration, VSCodeIntegration, VSCodiumIntegration]) {
    provider.prototype.detectInstallation = async () => null;
    provider.prototype.validateInstallation = async () => null;
}
TerminalAdapterService.prototype.discover = async () => [];
TerminalAdapterService.prototype.isAvailable = async () => false;
