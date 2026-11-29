import type { RepoEvidence, WebsiteEvidence } from "@/lib/types";
import {
  assertSafeExternalUrl,
  safeExternalFetch,
} from "@/lib/security/network";

const IGNORED_PATH_REGEX =
  /(node_modules|dist|build|\.next|\.env|secret|private|lock|\.png$|\.jpg$|\.mp4$)/i;
const FRONTEND_PATH_REGEX = /(src|app|pages|components|public|styles)/i;
const BACKEND_PATH_REGEX =
  /(server|backend|api|routes|controllers|models|schema|migrations|Dockerfile|requirements\.txt|pyproject\.toml|main\.py|app\.py)/i;

const GITHUB_SEGMENT_REGEX = /^[A-Za-z0-9._-]{1,100}$/;

interface GitHubTreeResponse {
  tree?: Array<{ path: string; type?: string }>;
}

interface GitHubRepoResponse {
  default_branch?: string;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 9000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function collectGitHubEvidence(
  owner: string,
  repo: string,
  githubToken?: string
): Promise<{ accessible: boolean; evidence: RepoEvidence }> {
  if (
    !owner ||
    !repo ||
    !GITHUB_SEGMENT_REGEX.test(owner) ||
    !GITHUB_SEGMENT_REGEX.test(repo)
  ) {
    return {
      accessible: false,
      evidence: {
        repository_access: "inaccessible",
        default_branch: "",
        readme_summary: "",
        files_inspected: [],
        frontend_evidence: [],
        backend_evidence: [],
        inspection_limitations: ["Missing or invalid GitHub owner/repo"],
      },
    };
  }

  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "AI-Hackathon-Master-Evaluator/1.0",
  };
  if (githubToken?.trim()) {
    headers.Authorization = `Bearer ${githubToken.trim()}`;
  }

  const encodedOwner = encodeURIComponent(owner);
  const encodedRepo = encodeURIComponent(repo);

  try {
    const metaRes = await fetchWithTimeout(
      `https://api.github.com/repos/${encodedOwner}/${encodedRepo}`,
      { headers }
    );
    const accessible = metaRes.status === 200;
    const metaJson = accessible
      ? ((await metaRes.json().catch(() => ({}))) as GitHubRepoResponse)
      : {};
    const branchRef = String(metaJson.default_branch || "HEAD");

    const [treeRes, readmeRes] = await Promise.all([
      fetchWithTimeout(
        `https://api.github.com/repos/${encodedOwner}/${encodedRepo}/git/trees/${encodeURIComponent(branchRef)}?recursive=1`,
        { headers }
      ),
      fetchWithTimeout(
        `https://api.github.com/repos/${encodedOwner}/${encodedRepo}/readme`,
        {
          headers: {
            ...headers,
            Accept: "application/vnd.github.raw+json",
          },
        }
      ),
    ]);

    const treeJson =
      treeRes.status === 200
        ? ((await treeRes.json().catch(() => ({}))) as GitHubTreeResponse)
        : {};
    const readmeText =
      readmeRes.status === 200 ? await readmeRes.text().catch(() => "") : "";

    const allPaths = Array.isArray(treeJson.tree)
      ? treeJson.tree.map((t) => String(t.path || ""))
      : [];
    const safePaths = allPaths.filter((p) => !IGNORED_PATH_REGEX.test(p));
    const frontendFiles = safePaths
      .filter((p) => FRONTEND_PATH_REGEX.test(p))
      .slice(0, 25);
    const backendFiles = safePaths
      .filter((p) => BACKEND_PATH_REGEX.test(p))
      .slice(0, 25);

    return {
      accessible,
      evidence: {
        repository_access: accessible ? "accessible" : "inaccessible",
        default_branch: String(metaJson.default_branch ?? ""),
        readme_summary: readmeText.slice(0, 1500),
        files_inspected: safePaths.slice(0, 50),
        frontend_evidence: frontendFiles,
        backend_evidence: backendFiles,
        inspection_limitations: accessible
          ? ["Bounded file tree and README inspection; student code never executed"]
          : [
              `Repository private or inaccessible (GitHub HTTP ${metaRes.status}); unable to verify`,
            ],
      },
    };
  } catch (err) {
    return {
      accessible: false,
      evidence: {
        repository_access: "inaccessible",
        default_branch: "",
        readme_summary: "",
        files_inspected: [],
        frontend_evidence: [],
        backend_evidence: [],
        inspection_limitations: [
          `GitHub lookup failed: ${err instanceof Error ? err.message : "network error"}`,
        ],
      },
    };
  }
}

function stripHtmlSummary(html: string): {
  title: string;
  textExcerpt: string;
  navItems: string[];
  buttonCount: number;
  formCount: number;
} {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, " ").trim() : "";

  const navMatches = [
    ...html.matchAll(/<(?:nav|header)[^>]*>([\s\S]*?)<\/(?:nav|header)>/gi),
  ]
    .map((m) => m[1])
    .join(" ");
  const anchorMatches = [...navMatches.matchAll(/<a[^>]*>([\s\S]*?)<\/a>/gi)]
    .map((m) => m[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const navItems = [...new Set(anchorMatches)].slice(0, 15);

  const buttonCount = (
    html.match(/<button\b|role=["']button["']|type=["']submit["']/gi) || []
  ).length;
  const formCount = (html.match(/<form\b/gi) || []).length;

  const withoutScripts = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return {
    title,
    textExcerpt: withoutScripts.slice(0, 1500),
    navItems,
    buttonCount,
    formCount,
  };
}

export async function auditLiveWebsite(
  url: string,
  browserlessToken?: string
): Promise<WebsiteEvidence> {
  if (!url) {
    return {
      submitted_url: "",
      http_status: 0,
      load_status: "failed_or_unavailable",
      page_title: "",
      visible_text_excerpt: "",
      button_count: 0,
      form_count: 0,
      navigation_items: [],
      console_errors: [],
      limitations: ["Missing Live_Website_URL"],
    };
  }

  // Enforce strict SSRF policy BEFORE Browserless or direct HTTP fetch
  try {
    await assertSafeExternalUrl(url, { allowLocalhost: false });
  } catch (err) {
    return {
      submitted_url: url,
      http_status: 0,
      load_status: "failed_or_unavailable",
      page_title: "",
      visible_text_excerpt: "",
      button_count: 0,
      form_count: 0,
      navigation_items: [],
      console_errors: [],
      limitations: [
        err instanceof Error
          ? err.message
          : "URL blocked by SSRF security policy",
      ],
    };
  }

  if (browserlessToken?.trim()) {
    try {
      const code =
        "export default async function ({ page, context }) { const url = context.url; const consoleErrors = []; const limitations = []; page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(String(msg.text() || '').slice(0, 200)); }); page.on('pageerror', (err) => { consoleErrors.push(String(err?.message || err || '').slice(0, 200)); }); let httpStatus = 0; let loadStatus = 'failed'; try { const res = await page.goto(url, { waitUntil: 'networkidle2', timeout: 25000 }).catch(async () => { limitations.push('networkidle2 timed out; fell back to domcontentloaded'); return await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15000 }); }); httpStatus = res ? res.status() : 0; loadStatus = httpStatus >= 200 && httpStatus < 400 ? 'loaded' : 'failed'; await new Promise((r) => setTimeout(r, 1500)); } catch (e) { limitations.push('Navigation failed: ' + String(e?.message || e).slice(0, 200)); } let dom = { page_title: '', visible_text_excerpt: '', button_count: 0, form_count: 0, navigation_items: [] }; if (loadStatus === 'loaded') { try { dom = await page.evaluate(() => { const text = (document.body?.innerText || '').replace(/\\s+/g, ' ').trim(); const navEls = Array.from(document.querySelectorAll('nav a, header a, [role=navigation] a')); const navItems = [...new Set(navEls.map(a => (a.innerText || a.textContent || '').replace(/\\s+/g, ' ').trim()).filter(Boolean))].slice(0, 15); const buttons = document.querySelectorAll('button, [role=button], input[type=submit]').length; const forms = document.querySelectorAll('form').length; return { page_title: document.title || '', visible_text_excerpt: text.slice(0, 1500), button_count: buttons, form_count: forms, navigation_items: navItems }; }); } catch (e) { limitations.push('DOM inspection error: ' + String(e?.message || e).slice(0, 200)); } } return { data: { submitted_url: url, http_status: httpStatus, load_status: loadStatus, page_title: dom.page_title, visible_text_excerpt: dom.visible_text_excerpt, button_count: dom.button_count, form_count: dom.form_count, navigation_items: dom.navigation_items, console_errors: consoleErrors.slice(0, 20), limitations }, type: 'application/json' };}";
      const res = await fetchWithTimeout(
        `https://production-sfo.browserless.io/function?token=${encodeURIComponent(browserlessToken.trim())}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code, context: { url } }),
        },
        35000
      );
      if (res.ok) {
        const json = (await res.json()) as { data?: WebsiteEvidence };
        const data = json.data;
        if (data && data.load_status) {
          return {
            submitted_url: data.submitted_url || url,
            http_status: Number(data.http_status || 0),
            load_status:
              data.load_status === "loaded" ? "loaded" : "failed_or_unavailable",
            page_title: String(data.page_title || ""),
            visible_text_excerpt: String(data.visible_text_excerpt || ""),
            button_count: Number(data.button_count || 0),
            form_count: Number(data.form_count || 0),
            navigation_items: Array.isArray(data.navigation_items)
              ? data.navigation_items
              : [],
            console_errors: Array.isArray(data.console_errors)
              ? data.console_errors
              : [],
            limitations: Array.isArray(data.limitations) ? data.limitations : [],
          };
        }
      }
    } catch {
      // Fall through to SSRF-guarded direct HTTP fetch
    }
  }

  try {
    const res = await safeExternalFetch(
      url,
      {
        method: "GET",
        headers: {
          "User-Agent": "AI-Hackathon-Master-Evaluator/1.0",
          Accept: "text/html,application/xhtml+xml,*/*",
        },
      },
      9000,
      { allowLocalhost: false, maxRedirects: 3 }
    );
    const loaded = res.status >= 200 && res.status < 400;
    const html = await res.text().catch(() => "");
    const dom = stripHtmlSummary(html);
    return {
      submitted_url: url,
      http_status: res.status,
      load_status: loaded ? "loaded" : "failed_or_unavailable",
      page_title: dom.title,
      visible_text_excerpt: dom.textExcerpt,
      button_count: dom.buttonCount,
      form_count: dom.formCount,
      navigation_items: dom.navItems,
      console_errors: [],
      limitations: [
        browserlessToken?.trim()
          ? "Browserless unavailable; inspected via SSRF-guarded direct HTTP fetch"
          : "Direct HTTP fetch audit (Browserless token not configured; client-side JS runtime errors not captured)",
      ],
    };
  } catch (err) {
    return {
      submitted_url: url,
      http_status: 0,
      load_status: "failed_or_unavailable",
      page_title: "",
      visible_text_excerpt: "",
      button_count: 0,
      form_count: 0,
      navigation_items: [],
      console_errors: [],
      limitations: [
        `Live site audit failed: ${err instanceof Error ? err.message : "network error"}`,
      ],
    };
  }
}

/**
 * Mirrors n8n node "12 - Build Evidence JSON" deterministic scoring (screenshot-free).
 */
export function computeDeterministicScores(
  repoEvidence: RepoEvidence,
  ghAccessible: boolean,
  web: WebsiteEvidence
): { deployment_score: number; evidence_score: number } {
  const siteLoaded =
    web.load_status === "loaded" &&
    web.http_status >= 200 &&
    web.http_status < 400;
  const hasVisibleContent =
    String(web.visible_text_excerpt || "").trim().length > 40;
  const consoleErrors = Array.isArray(web.console_errors)
    ? web.console_errors
    : [];

  let deployment_score = 0;
  if (siteLoaded) deployment_score += 10;
  if (hasVisibleContent) deployment_score += 5;
  if (
    (web.navigation_items?.length || 0) > 0 ||
    (web.button_count || 0) > 0 ||
    (web.form_count || 0) > 0
  ) {
    deployment_score += 3;
  }
  if (siteLoaded && consoleErrors.length === 0) deployment_score += 2;

  const repoHasArtifacts =
    repoEvidence.files_inspected.length > 0 ||
    Boolean(repoEvidence.readme_summary.trim());
  const hasCodeOrContent =
    repoEvidence.frontend_evidence.length > 0 ||
    repoEvidence.backend_evidence.length > 0 ||
    hasVisibleContent;

  let evidence_score = 0;
  if (ghAccessible) evidence_score += 5;
  if (repoHasArtifacts) evidence_score += 4;
  if (siteLoaded) evidence_score += 4;
  if (hasCodeOrContent) evidence_score += 2;

  return { deployment_score, evidence_score };
}
