// Creates the dev workspaces of an empty database through Twenty's own sign-up and activation services, the
// ones a person signing up on a new server goes through (AuthService.signInUp, then
// WorkspaceService.activateWorkspace: Twenty's prefill, then the pre-installed apps). Workspaces and logins
// come from accounts.json. Run by up.sh on its first run only, from packages/twenty-server (the server's .env
// is read from the working directory), before the server starts. Never touches a database that has a workspace.
//
// Order matters. In single-workspace mode Twenty signs everyone into the newest workspace
// (workspace-domains.service.ts getDefaultWorkspace), so the hidden test workspace is made first and ours last.
// Sign-up on a server that has a workspace needs multi-workspace on; the server .env keeps it off and
// overrides process env (core.datasource.ts loads it with override), so this process turns it on in its
// own config service only, for the second workspace.
const { join } = require('node:path');

// TWENTY_SERVER_DIST: the desktop shell runs this with cwd <data>/run (its own .env), not packages/twenty-server.
const DIST = process.env.TWENTY_SERVER_DIST || join(process.cwd(), 'dist');
const { NestFactory } = require(require.resolve('@nestjs/core', { paths: [DIST] }));
const { CommandModule } = require(join(DIST, 'command/command.module.js'));
const { AuthService } = require(join(DIST, 'engine/core-modules/auth/services/auth.service.js'));
const { WorkspaceService } = require(join(DIST, 'engine/core-modules/workspace/services/workspace.service.js'));
const { TwentyConfigService } = require(join(DIST, 'engine/core-modules/twenty-config/twenty-config.service.js'));
// ALAMEEN_ACCOUNTS: a box's own logins (alameen/server/deploy.sh), same shape as accounts.json.
const accounts = require(process.env.ALAMEEN_ACCOUNTS || './accounts.json');

(async () => {
  const app = await NestFactory.createApplicationContext(CommandModule, { logger: ['error', 'warn'] });
  try {
    const auth = app.get(AuthService, { strict: false });
    const workspaces = app.get(WorkspaceService, { strict: false });
    const config = app.get(TwentyConfigService, { strict: false });
    const count = await workspaces.workspaceRepository.count({ withDeleted: true });
    if (count !== 0) throw new Error(`the database already has ${count} workspace(s): create-workspaces.cjs only runs on an empty one`);

    const get = config.get.bind(config);
    for (const [i, { workspace: displayName, owner }] of [accounts.test, accounts.ours].entries()) {
      // A production server (alameen/server) also limits new workspaces to its admin, who does not exist yet.
      const lifted = { IS_MULTIWORKSPACE_ENABLED: true, IS_WORKSPACE_CREATION_LIMITED_TO_SERVER_ADMINS: false };
      if (i > 0) config.get = (key) => (key in lifted ? lifted[key] : get(key));
      const { user, workspace } = await auth.signInUp({
        userData: { type: 'newUser', newUserPayload: { email: owner.email, firstName: owner.firstName, lastName: owner.lastName, locale: owner.locale } },
        authParams: { provider: 'password', password: owner.password },
      });
      const t0 = Date.now();
      await workspaces.activateWorkspace(user, workspace, { displayName });
      console.log(JSON.stringify({ workspace: displayName, id: workspace.id, owner: owner.email, activateMs: Date.now() - t0 }));
    }
    config.get = get;
  } catch (e) {
    console.error('FAILED', e);
    process.exitCode = 1;
  } finally {
    await app.close();
  }
})();
