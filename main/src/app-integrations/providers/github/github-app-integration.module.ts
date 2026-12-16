import { Module } from '@mariodebono/di';
import { ElectronModule } from '@mariodebono/di-electron';
import { AppIntegrationsModule } from '../../app-integrations.module.js';
import { GitHubApiClient } from './github-api.client.js';
import { GitHubAppIntegrationProvider } from './github-app-integration.provider.js';
import { GitHubAuthBrokerClient } from './github-auth-broker.client.js';
import { GitHubAuthLoopbackListenerService } from './github-auth-loopback-listener.service.js';
import { GitHubRepositoryBrowsingCapability } from './github-repository-browsing.capability.js';
import { GitHubRepositoryCreationCapability } from './github-repository-creation.capability.js';

/** Registers the GitHub app integration provider. */
@Module({
    imports: [ElectronModule, AppIntegrationsModule],
    providers: [
        GitHubApiClient,
        GitHubAuthBrokerClient,
        GitHubAuthLoopbackListenerService,
        GitHubAppIntegrationProvider,
        GitHubRepositoryBrowsingCapability,
        GitHubRepositoryCreationCapability,
    ],
})
export class GitHubAppIntegrationModule {}
