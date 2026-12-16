import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.join(__dirname, 'data');
const TERRARIUMS_PATH = path.join(DATA_DIR, 'terrariums.json');
const CATALOG_PATH = path.join(DATA_DIR, 'starter-catalog.json');
const DIST_DIR = path.join(__dirname, 'dist');
const PUBLIC_MODELS_DIR = path.join(__dirname, 'public', 'models');
const DIST_MODELS_DIR = path.join(DIST_DIR, 'models');

const ALLOWED_CC_LICENSES = new Set([
  'cc0',
  'cc-by',
  'cc-by-sa',
  'cc-by-nc',
  'cc-by-nd',
  'cc-by-nc-sa',
  'cc-by-nc-nd'
]);

const INAT_CATEGORY_TAXON = {
  all: '47120,47115', // Arthropoda + Mollusca
  isopods: '48147',
  beetles: '47208',
  mantises: '48112',
  spiders: '47118',
  snails: '47114',
  butterflies: '47157'
};

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp'
};

const USER_AGENT = 'TerrariumArchive/0.1 (educational-naturalist-project)';
const CACHE_TTL_MS = 15 * 60 * 1000;
const PHOTO_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const apiCache = new Map();
let starterPhotoCache = { ts: 0, map: null };

function getCached(key) {
  const entry = apiCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > CACHE_TTL_MS) {
    apiCache.delete(key);
    return null;
  }
  return entry.value;
}

function setCached(key, value) {
  if (apiCache.size > 200) {
    const oldest = apiCache.keys().next().value;
    apiCache.delete(oldest);
  }
  apiCache.set(key, { ts: Date.now(), value });
}

function loadStarterCatalog() {
  const raw = fs.readFileSync(CATALOG_PATH, 'utf8');
  return JSON.parse(raw);
}

function hasModelFile(sp) {
  if (sp && sp.rigType && sp.available) return true;
  if (!sp || !sp.modelUrl) return false;
  const filename = path.basename(sp.modelUrl);
  return (
    fs.existsSync(path.join(PUBLIC_MODELS_DIR, filename)) ||
    fs.existsSync(path.join(DIST_MODELS_DIR, filename))
  );
}

function ensureTerrariumsFile() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(TERRARIUMS_PATH)) {
    const demoEditToken = 'demo-edit-' + crypto.randomBytes(8).toString('hex');
    const seed = {
      'maris-moss-tank': {
        slug: 'maris-moss-tank',
        title: "mari's moss tank",
        ownerName: 'mari',
        bio: 'Sunlit macro earth diorama with verified adult specimens.',
        editToken: demoEditToken,
        isDemo: true,
        createdAt: new Date().toISOString(),
        specimens: [
          {
            instanceId: 'spec-roly-1',
            speciesId: 'armadillidium-vulgare',
            nickname: '',
            note: 'scuttling around the warm sunlit soil',
            x: -0.22,
            z: 1.05,
            rotationY: 0.48
          },
          {
            instanceId: 'spec-theo-2',
            speciesId: 'coccinella-septempunctata',
            nickname: '',
            note: "that's my favorite!",
            x: 0.9,
            z: 0.16,
            rotationY: -1.12
          }
        ]
      }
    };
    fs.writeFileSync(TERRARIUMS_PATH, JSON.stringify(seed, null, 2));
  }
}

function readTerrariums() {
  ensureTerrariumsFile();
  return JSON.parse(fs.readFileSync(TERRARIUMS_PATH, 'utf8'));
}

function writeTerrariums(data) {
  fs.writeFileSync(TERRARIUMS_PATH, JSON.stringify(data, null, 2));
}

function sanitizeTerrariumForPublic(t) {
  const { editToken: _secret, ...pub } = t;
  return pub;
}

function makeSlug(title) {
  const base = String(title || 'my-terrarium')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36) || 'terrarium';
  return `${base}-${crypto.randomBytes(2).toString('hex')}`;
}

function filterLicenseSafePhoto(photo) {
  if (!photo || !photo.license_code) return null;
  const code = String(photo.license_code).toLowerCase();
  if (!ALLOWED_CC_LICENSES.has(code)) return null;
  return {
    url: photo.medium_url || photo.url || null,
    squareUrl: photo.square_url || photo.url || null,
    licenseCode: code.toUpperCase(),
    attribution: photo.attribution || 'iNaturalist contributor'
  };
}

function pickLicenseSafeTaxonPhoto(taxon) {
  if (!taxon) return null;
  const direct = filterLicenseSafePhoto(taxon.default_photo);
  if (direct) return direct;
  for (const tp of taxon.taxon_photos || []) {
    const safe = filterLicenseSafePhoto(tp && tp.photo);
    if (safe) return safe;
  }
  return null;
}

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'application/json'
    },
    signal: AbortSignal.timeout(9000)
  });
  if (!res.ok) {
    throw new Error(`Upstream HTTP ${res.status}`);
  }
  return res.json();
}

function sendJson(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 512 * 1024) {
        reject(new Error('Body too large'));
      }
    });
    req.on('end', () => {
      if (!body) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

async function getStarterPhotoMap(catalog) {
  const ids = [...new Set(catalog.map((s) => s.inatTaxonId).filter(Boolean))];
  if (
    starterPhotoCache.map &&
    Date.now() - starterPhotoCache.ts < PHOTO_CACHE_TTL_MS &&
    ids.every((id) => starterPhotoCache.map.has(id))
  ) {
    return starterPhotoCache.map;
  }

  const photoMap = new Map();
  if (!ids.length) return photoMap;

  try {
    const data = await fetchJson(`https://api.inaturalist.org/v1/taxa/${ids.join(',')}`);
    for (const t of data.results || []) {
      const safe = pickLicenseSafeTaxonPhoto(t);
      if (safe) photoMap.set(t.id, safe);
    }
    if (photoMap.size > 0) {
      starterPhotoCache = { ts: Date.now(), map: photoMap };
    }
  } catch {
    // Keep cache empty on offline/transient failure so later requests can hydrate
  }
  return photoMap;
}

async function handleApi(req, res, urlObj) {
  const pathname = urlObj.pathname;

  if (req.method === 'GET' && pathname === '/api/catalog') {
    const rawCatalog = loadStarterCatalog();
    const photoMap = await getStarterPhotoMap(rawCatalog);
    const catalog = rawCatalog.map((sp) => ({
      ...sp,
      photo: photoMap.get(sp.inatTaxonId) || null,
      modelFilePresent: hasModelFile(sp)
    }));
    return sendJson(res, 200, { catalog });
  }

  if (req.method === 'GET' && pathname === '/api/species/search') {
    const q = (urlObj.searchParams.get('q') || '').trim();
    const category = (urlObj.searchParams.get('category') || 'all').toLowerCase();
    const explore = urlObj.searchParams.get('explore') === '1';
    const page = Math.max(1, Math.min(500, parseInt(urlObj.searchParams.get('page') || '1', 10) || 1));
    const perPage = 20;
    const catalog = loadStarterCatalog();
    const photoMap = await getStarterPhotoMap(catalog);

    // Local starter catalog matches first
    const qLower = q.toLowerCase();
    const localMatches = catalog
      .filter((sp) => {
        const catOk = category === 'all' || sp.category === category;
        if (!catOk) return false;
        if (!qLower) return true;
        return (
          sp.commonName.toLowerCase().includes(qLower) ||
          sp.scientificName.toLowerCase().includes(qLower) ||
          sp.taxonomy.toLowerCase().includes(qLower)
        );
      })
      .map((sp) => ({
        id: sp.id,
        commonName: sp.commonName,
        scientificName: sp.scientificName,
        authorship: sp.authorship,
        taxonomy: sp.taxonomy,
        category: sp.category,
        inatTaxonId: sp.inatTaxonId,
        gbifKey: sp.gbifKey,
        available: sp.available,
        availabilityLabel: sp.available ? 'Ready in 3D' : '3D Specimen Coming Soon',
        modelUrl: sp.modelUrl,
        rigType: sp.rigType || null,
        modelFilePresent: hasModelFile(sp),
        taxonomicStatus: sp.taxonomicStatus,
        inStarterCatalog: true,
        photo: photoMap.get(sp.inatTaxonId) || null,
        inatUrl: `https://www.inaturalist.org/taxa/${sp.inatTaxonId}`
      }));

    if (!q && !explore) {
      return sendJson(res, 200, {
        results: page === 1 ? localMatches : [],
        page,
        perPage,
        totalResults: localMatches.length,
        hasMore: false,
        source: 'starter-catalog'
      });
    }

    const cacheKey = `search:${category}:${explore ? '1' : '0'}:p${page}:${qLower}`;
    const cached = getCached(cacheKey);
    if (cached) {
      return sendJson(res, 200, cached);
    }

    const taxonId = INAT_CATEGORY_TAXON[category] || INAT_CATEGORY_TAXON.all;
    const inatEndpoint = new URL('https://api.inaturalist.org/v1/taxa');
    if (q) inatEndpoint.searchParams.set('q', q);
    else inatEndpoint.searchParams.set('order_by', 'observations_count');
    inatEndpoint.searchParams.set('taxon_id', taxonId);
    inatEndpoint.searchParams.set('rank', 'species,genus');
    inatEndpoint.searchParams.set('per_page', String(perPage));
    inatEndpoint.searchParams.set('page', String(page));

    let remoteResults = [];
    let remoteTotal = 0;
    let upstreamError = null;
    try {
      const data = await fetchJson(inatEndpoint.toString());
      remoteTotal = Number(data.total_results) || 0;
      const byInatId = new Map(catalog.map((s) => [s.inatTaxonId, s]));
      const bySciName = new Map(catalog.map((s) => [s.scientificName.toLowerCase(), s]));

      remoteResults = (data.results || []).map((taxon) => {
        const matched =
          byInatId.get(taxon.id) || bySciName.get(String(taxon.name || '').toLowerCase());
        const available = Boolean(matched && matched.available);
        return {
          id: matched ? matched.id : `inat-${taxon.id}`,
          commonName:
            (matched && matched.commonName) || taxon.preferred_common_name || taxon.name,
          scientificName: (matched && matched.scientificName) || taxon.name,
          authorship: matched ? matched.authorship : '',
          taxonomy: matched ? matched.taxonomy : `Rank: ${taxon.rank || 'taxon'}`,
          category: matched ? matched.category : category,
          inatTaxonId: taxon.id,
          gbifKey: matched ? matched.gbifKey : null,
          available,
          availabilityLabel: available ? 'Ready in 3D' : '3D Specimen Coming Soon',
          modelUrl: matched ? matched.modelUrl : null,
          rigType: matched ? matched.rigType || null : null,
          modelFilePresent: matched ? hasModelFile(matched) : false,
          taxonomicStatus: matched ? matched.taxonomicStatus : taxon.rank,
          inStarterCatalog: Boolean(matched),
          photo: pickLicenseSafeTaxonPhoto(taxon),
          inatUrl: `https://www.inaturalist.org/taxa/${taxon.id}`
        };
      });
    } catch (err) {
      upstreamError = err.message;
    }

    // Deduplicate remote matches against local starter matches across every page
    const seenInat = new Set(localMatches.map((m) => m.inatTaxonId));
    const dedupedRemote = remoteResults.filter((r) => !seenInat.has(r.inatTaxonId));
    const merged = page === 1 ? [...localMatches, ...dedupedRemote] : dedupedRemote;
    const cappedTotal = Math.min(remoteTotal, 10000);
    const hasMore = !upstreamError && remoteResults.length > 0 && page * perPage < cappedTotal;
    const totalResults = upstreamError ? localMatches.length : Math.max(remoteTotal, merged.length);

    const payload = {
      results: merged,
      page,
      perPage,
      totalResults,
      hasMore,
      source: upstreamError ? 'starter-catalog-fallback' : 'inaturalist+starter-catalog',
      upstreamError
    };
    if (!upstreamError) setCached(cacheKey, payload);
    return sendJson(res, 200, payload);
  }

  if (req.method === 'GET' && pathname === '/api/species/verify') {
    const name = (urlObj.searchParams.get('name') || '').trim();
    const inatIdParam = urlObj.searchParams.get('inatId');
    const inatId = inatIdParam ? Number(inatIdParam) : null;
    if (!name && !inatId) {
      return sendJson(res, 400, { error: 'Provide name or inatId' });
    }

    const cacheKey = `verify:${name.toLowerCase()}:${inatId || ''}`;
    const cached = getCached(cacheKey);
    if (cached) {
      return sendJson(res, 200, cached);
    }

    const catalog = loadStarterCatalog();
    const curated = catalog.find(
      (s) =>
        (inatId && s.inatTaxonId === inatId) ||
        (name && s.scientificName.toLowerCase() === name.toLowerCase())
    );

    let gbif = null;
    if (name) {
      try {
        const gbifUrl = `https://api.gbif.org/v1/species/match?name=${encodeURIComponent(name)}`;
        const match = await fetchJson(gbifUrl);
        if (match && match.usageKey) {
          gbif = {
            usageKey: match.usageKey,
            scientificName: match.scientificName,
            canonicalName: match.canonicalName,
            status: match.status,
            rank: match.rank,
            matchType: match.matchType,
            lineage: [match.kingdom, match.phylum, match.class, match.order, match.family, match.genus]
              .filter(Boolean)
              .join(' › '),
            url: `https://www.gbif.org/species/${match.usageKey}`
          };
        }
      } catch {
        gbif = null;
      }
    }

    let inat = null;
    const targetInatId = inatId || (curated ? curated.inatTaxonId : null);
    if (targetInatId) {
      try {
        const data = await fetchJson(`https://api.inaturalist.org/v1/taxa/${targetInatId}`);
        const t = data.results && data.results[0];
        if (t) {
          inat = {
            id: t.id,
            name: t.name,
            preferredCommonName: t.preferred_common_name || null,
            rank: t.rank,
            observationsCount: t.observations_count || 0,
            photo: pickLicenseSafeTaxonPhoto(t),
            communitySummary: t.wikipedia_summary
              ? String(t.wikipedia_summary).replace(/<[^>]+>/g, '')
              : null,
            communitySummarySource: t.wikipedia_summary ? 'Wikipedia (via iNaturalist)' : null,
            wikipediaUrl: t.wikipedia_url || null,
            inatUrl: `https://www.inaturalist.org/taxa/${t.id}`
          };
        }
      } catch {
        inat = null;
      }
    }

    const payload = {
      curated: curated
        ? {
            ...curated,
            modelFilePresent: hasModelFile(curated.modelUrl)
          }
        : null,
      gbif,
      inat
    };
    if (gbif || inat) setCached(cacheKey, payload);
    return sendJson(res, 200, payload);
  }

  if (req.method === 'GET' && pathname === '/api/demo-session') {
    const terrariums = readTerrariums();
    const demo = terrariums['maris-moss-tank'];
    if (!demo) return sendJson(res, 404, { error: 'Demo terrarium missing' });
    return sendJson(res, 200, {
      slug: demo.slug,
      editToken: demo.editToken
    });
  }

  if (req.method === 'POST' && pathname === '/api/terrariums') {
    const body = await readBody(req);
    const title = String(body.title || 'My Sunlit Terrarium').trim().slice(0, 60);
    const ownerName = String(body.ownerName || 'naturalist').trim().slice(0, 32);
    const bio = String(body.bio || 'A personal collection of verified invertebrates.').trim().slice(0, 180);

    const terrariums = readTerrariums();
    let slug = makeSlug(title);
    while (terrariums[slug]) slug = makeSlug(title);

    const editToken = 'edit-' + crypto.randomBytes(12).toString('hex');
    const created = {
      slug,
      title,
      ownerName,
      bio,
      editToken,
      isDemo: false,
      createdAt: new Date().toISOString(),
      specimens: Array.isArray(body.specimens)
        ? body.specimens
        : [
            {
              instanceId: 'spec-' + crypto.randomBytes(4).toString('hex'),
              speciesId: 'armadillidium-vulgare',
              nickname: '',
              note: 'settling into the warm soil!',
              x: -1.25,
              z: 0.65,
              rotationY: 0.75
            }
          ]
    };
    terrariums[slug] = created;
    writeTerrariums(terrariums);
    return sendJson(res, 201, {
      slug,
      editToken,
      terrarium: sanitizeTerrariumForPublic(created)
    });
  }

  const terrariumMatch = pathname.match(/^\/api\/terrariums\/([a-z0-9-]+)$/);
  if (terrariumMatch) {
    const slug = terrariumMatch[1];
    const terrariums = readTerrariums();
    const record = terrariums[slug];
    if (!record) return sendJson(res, 404, { error: 'Terrarium not found' });

    if (req.method === 'GET') {
      return sendJson(res, 200, { terrarium: sanitizeTerrariumForPublic(record) });
    }

    if (req.method === 'PATCH') {
      const token = req.headers['x-edit-token'];
      if (!token || token !== record.editToken) {
        return sendJson(res, 403, { error: 'Invalid or missing owner edit token' });
      }
      const body = await readBody(req);
      if (typeof body.title === 'string' && body.title.trim()) {
        record.title = body.title.trim().slice(0, 60);
      }
      if (typeof body.ownerName === 'string' && body.ownerName.trim()) {
        record.ownerName = body.ownerName.trim().slice(0, 32);
      }
      if (typeof body.bio === 'string') {
        record.bio = body.bio.trim().slice(0, 180);
      }
      if (Array.isArray(body.specimens)) {
        const catalogIds = new Set(
          loadStarterCatalog()
            .filter((s) => s.available)
            .map((s) => s.id)
        );
        record.specimens = body.specimens
          .filter((sp) => sp && catalogIds.has(sp.speciesId))
          .slice(0, 24)
          .map((sp) => ({
            instanceId: String(sp.instanceId || 'spec-' + crypto.randomBytes(4).toString('hex')).slice(0, 40),
            speciesId: sp.speciesId,
            nickname: String(sp.nickname || '').trim().slice(0, 28),
            note: String(sp.note || '').trim().slice(0, 140),
            x: Math.max(-3.6, Math.min(3.6, Number(sp.x) || 0)),
            z: Math.max(-1.7, Math.min(2.0, Number(sp.z) || 0)),
            rotationY: Number(sp.rotationY) || 0
          }));
      }
      record.updatedAt = new Date().toISOString();
      terrariums[slug] = record;
      writeTerrariums(terrariums);
      return sendJson(res, 200, { terrarium: sanitizeTerrariumForPublic(record) });
    }
  }

  return sendJson(res, 404, { error: 'Unknown API endpoint' });
}

function serveStatic(req, res, pathname) {
  let targetPath = pathname === '/' ? '/index.html' : pathname;
  // Support SPA share routes /t/<slug>
  if (targetPath.startsWith('/t/')) {
    targetPath = '/index.html';
  }

  const safeRel = path.normalize(targetPath).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(DIST_DIR, safeRel);

  // Fallback to public/models during dev or if dist/models wasn't copied
  if (!fs.existsSync(filePath) && safeRel.startsWith(path.sep + 'models' + path.sep)) {
    filePath = path.join(__dirname, 'public', safeRel);
  }
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST_DIR, 'index.html');
  }
  if (!fs.existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Build not found. Run npm run build first.');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': contentType });
  fs.createReadStream(filePath).pipe(res);
}

ensureTerrariumsFile();

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url || '/', `http://localhost:${PORT}`);
    if (urlObj.pathname.startsWith('/api/')) {
      await handleApi(req, res, urlObj);
    } else {
      serveStatic(req, res, urlObj.pathname);
    }
  } catch (err) {
    console.error('Server error:', err);
    sendJson(res, 500, { error: err.message || 'Internal server error' });
  }
});

server.listen(PORT, () => {
  console.log(`Terrarium server running at http://localhost:${PORT}/t/maris-moss-tank`);
});
