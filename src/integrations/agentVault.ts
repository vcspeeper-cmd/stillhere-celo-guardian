import { chromium, tokensForUrl } from '@agentvault/playwright';
import type { SdkPage, TokenCatalogLogin } from '@agentvault/playwright';
import { required } from '../config.js';
import type { Config, VaultAction } from '../config.js';
import type { Report } from './altana.js';

const ACTION_TIMEOUT = 10_000;
const sdk = { launch: chromium.launch, tokensForUrl };

async function marker(page: Pick<SdkPage, 'waitForSelector'>, selectors: string[]) {
  try {
    return await Promise.any(selectors.map(selector => page.waitForSelector(selector, { state: 'visible', timeout: ACTION_TIMEOUT }).then(() => selector)));
  } catch (error) {
    throw new Error('Agent Vault login inconclusive: no configured marker appeared', { cause: error });
  }
}

export async function runEmergencyWebCleanup(config: Config, runId: string, targetUrl: string | null, action: VaultAction,
  report: Report, io = sdk, ensureAllowed = () => {}) {
  const base = { mode: config.mode, runId, targetUrl: targetUrl ? new URL(targetUrl).origin + new URL(targetUrl).pathname : null,
    credentialsExposed: false } as const;
  if (config.mode === 'dry-run') {
    return { ...base, loginMatched: true, signedIn: true, actionPerformed: action, proxySessionUsed: false, simulated: true };
  }
  const recipe = required(config.vaultRecipe, 'VAULT_RECIPE_JSON');
  if (targetUrl !== recipe.targetUrl || action !== recipe.action) throw new Error('Vault URL and action must match the owner-approved recipe');
  const apiKey = required(config.e.SELF_AGENT_PAY_API_KEY, 'SELF_AGENT_PAY_API_KEY');
  let stage = 'opening a proxy session';
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    ensureAllowed();
    browser = await io.launch({ apiKey, proxyUrl: config.e.SELF_AGENT_PAY_PROXY_URL, timeout: ACTION_TIMEOUT,
      actionTimeoutMs: ACTION_TIMEOUT, strictApproval: true, resume: false, tunnel: true });
    report({ ...base, loginMatched: false, signedIn: false, proxySessionUsed: true });
    stage = 'matching the owner-approved login';
    const page = await browser.newPage();
    const loginPage = await page.goto(recipe.loginUrl ?? recipe.targetUrl, { waitUntil: 'domcontentloaded', timeout: ACTION_TIMEOUT });
    const url = new URL(loginPage.url);
    const allowed = new Set([new URL(recipe.targetUrl).hostname, new URL(recipe.loginUrl ?? recipe.targetUrl).hostname]);
    if (url.protocol !== 'https:' || !allowed.has(url.hostname)) throw new Error('Unexpected login host');
    const select = (entries: TokenCatalogLogin[]) => entries.filter(entry => !recipe.loginLabel || recipe.loginLabel === entry.label);
    const lookup = (u: string) => io.tokensForUrl(u, { apiKey, baseUrl: config.e.SELF_AGENT_PAY_API_URL });
    const catalog = await lookup(url.href);
    let matches = select(catalog.logins);
    if (matches.length === 0) {
      const related = catalog.relatedLogins.filter(l => allowed.has(l.website) && (!recipe.loginLabel || recipe.loginLabel === l.label));
      const sibling = related.length === 1 ? related[0] : undefined;
      const configuredLogin = recipe.loginUrl && new URL(recipe.loginUrl);
      if (sibling && configuredLogin && configuredLogin.hostname === sibling.website) {
        const landed = await page.goto(configuredLogin.href, { waitUntil: 'domcontentloaded', timeout: ACTION_TIMEOUT });
        if (new URL(landed.url).origin !== configuredLogin.origin) throw new Error('Unexpected related login redirect');
        matches = select((await lookup(landed.url)).logins);
      }
    }
    const login = matches.length === 1 ? matches[0] : undefined;
    if (!login) throw new Error('No unique eligible login');
    report({ loginMatched: true });
    stage = 'submitting the login';
    await page.fill(recipe.identifier, required(login.tokens[recipe.identifierType], `Vault ${recipe.identifierType} token`));
    if (recipe.next) await page.click(recipe.next);
    await page.waitForSelector(recipe.password, { state: 'visible', timeout: ACTION_TIMEOUT });
    await page.fill(recipe.password, login.tokens.password);
    await page.click(recipe.submit);
    const markers = [recipe.signInError, recipe.signedIn];
    if (recipe.totp && login.hasTotp) markers.push(recipe.totp);
    let result = await marker(page, markers);
    if (recipe.totp && result === recipe.totp) {
      stage = 'confirming the authenticator challenge';
      const challenge = await page.detectChallenge();
      if (challenge.deliveredCode || (challenge.detected && challenge.type !== 'otp')) throw new Error('Owner interaction required');
      await page.fill(recipe.totp, required(login.tokens.totp, 'Vault TOTP token'));
      await page.click(required(recipe.totpSubmit, 'Vault TOTP submit selector'));
      result = await marker(page, [recipe.signInError, recipe.signedIn]);
    }
    if (result !== recipe.signedIn || await page.locator(`${recipe.signInError} >> visible=true`).count() !== 0) {
      throw new Error('Signed-in marker absent or rejection marker visible');
    }
    report({ signedIn: true });
    stage = `confirming ${action}`;
    if (recipe.loginUrl && recipe.loginUrl !== recipe.targetUrl) {
      await page.goto(recipe.targetUrl, { waitUntil: 'domcontentloaded', timeout: ACTION_TIMEOUT });
    }
    ensureAllowed();
    if (action === 'post_notice') await page.fill(required(recipe.noticeField, 'Vault notice field'), required(recipe.noticeText, 'Vault notice text'));
    if (action !== 'read_bill') {
      await page.waitForSelector(recipe.actionSuccess, { state: 'hidden', timeout: ACTION_TIMEOUT });
      ensureAllowed();
      await page.click(required(recipe.actionSelector, 'Vault action selector'));
    }
    await page.waitForSelector(recipe.actionSuccess, { state: 'visible', timeout: ACTION_TIMEOUT });
    // recordOutcome() marks a PURCHASE. No checkout took place. Only read the proxy audit.
    const outcome = await browser.outcome();
    return { ...base, loginMatched: true, signedIn: true, actionPerformed: action, proxySessionUsed: true,
      billingStatusMarkerVisible: action === 'read_bill', deniedCount: outcome.deniedCount, filledFieldKinds: outcome.filledFieldKinds };
  } catch {
    // Never propagate provider error details: they may contain page text or mock tokens.
    throw new Error(`Agent Vault failed while ${stage}; check owner recipe, token scope and portal markers`);
  } finally {
    if (browser) {
      try { await browser.close(); }
      catch { report({ proxyCloseConfirmed: false }); }
    }
  }
}
