/**
 * Vercel Serverless Function for SEC EDGAR API
 *
 * Deploy to Vercel with: vercel deploy
 * This handles all /api/sec/* routes
 */

const USER_AGENT = process.env.SEC_USER_AGENT || 'Metly Intelligence Platform contact@metly.ai';

// Simple in-memory cache (resets on cold start)
const cache = new Map();
const CACHE_TTL = 5 * 60 * 1000;

function getCached(key) {
  const item = cache.get(key);
  if (item && Date.now() - item.timestamp < CACHE_TTL) return item.data;
  cache.delete(key);
  return null;
}

function setCache(key, data) {
  cache.set(key, { data, timestamp: Date.now() });
}

export default async function handler(req, res) {
  // CORS headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const { path } = req.query;
  const route = Array.isArray(path) ? path.join('/') : path;

  try {
    // Route: /api/sec/search?q=query
    if (route === 'search') {
      return await handleSearch(req, res);
    }

    // Route: /api/sec/company/:cik
    if (route.startsWith('company/')) {
      const cik = route.replace('company/', '');
      return await handleCompany(cik, res);
    }

    // Route: /api/sec/filings/:cik
    if (route.startsWith('filings/')) {
      const cik = route.replace('filings/', '');
      return await handleFilings(cik, req.query, res);
    }

    // Route: /api/sec/facts/:cik
    if (route.startsWith('facts/')) {
      const cik = route.replace('facts/', '');
      return await handleFacts(cik, res);
    }

    return res.status(404).json({ error: 'Not found', availableRoutes: ['/api/sec/search', '/api/sec/company/:cik', '/api/sec/filings/:cik', '/api/sec/facts/:cik'] });

  } catch (error) {
    console.error('SEC Proxy Error:', error);
    return res.status(500).json({ error: 'Internal server error', message: error.message });
  }
}

async function handleSearch(req, res) {
  const { q } = req.query;

  if (!q || q.length < 2) {
    return res.status(400).json({ error: 'Query must be at least 2 characters' });
  }

  const cacheKey = 'company-tickers';
  let tickers = getCached(cacheKey);

  if (!tickers) {
    const response = await fetch('https://www.sec.gov/files/company_tickers.json', {
      headers: { 'User-Agent': USER_AGENT }
    });
    tickers = await response.json();
    setCache(cacheKey, tickers);
  }

  const query = q.toLowerCase();
  const results = Object.values(tickers)
    .filter(c => c.ticker?.toLowerCase().includes(query) || c.title?.toLowerCase().includes(query))
    .slice(0, 20)
    .map(c => ({ cik: String(c.cik_str).padStart(10, '0'), ticker: c.ticker, name: c.title }));

  return res.json({ query: q, results, total: results.length });
}

async function handleCompany(cik, res) {
  const paddedCik = cik.padStart(10, '0');
  const cacheKey = `company-${paddedCik}`;

  const cached = getCached(cacheKey);
  if (cached) return res.json({ ...cached, _cached: true });

  const response = await fetch(`https://data.sec.gov/submissions/CIK${paddedCik}.json`, {
    headers: { 'User-Agent': USER_AGENT, 'Accept': 'application/json' }
  });

  if (!response.ok) {
    return res.status(response.status).json({ error: `SEC API error: ${response.status}` });
  }

  const data = await response.json();
  const result = {
    cik: data.cik,
    name: data.name,
    sic: data.sic,
    sicDescription: data.sicDescription,
    tickers: data.tickers,
    exchanges: data.exchanges,
    fiscalYearEnd: data.fiscalYearEnd,
    stateOfIncorporation: data.stateOfIncorporation,
    filings: { recent: data.filings?.recent || {}, total: data.filings?.files?.length || 0 }
  };

  setCache(cacheKey, result);
  return res.json(result);
}

async function handleFilings(cik, query, res) {
  const { type, limit = 20 } = query;
  const paddedCik = cik.padStart(10, '0');

  const response = await fetch(`https://data.sec.gov/submissions/CIK${paddedCik}.json`, {
    headers: { 'User-Agent': USER_AGENT, 'Accept': 'application/json' }
  });

  if (!response.ok) {
    return res.status(response.status).json({ error: `SEC API error: ${response.status}` });
  }

  const data = await response.json();
  const recent = data.filings?.recent || {};
  let filings = [];
  const count = Math.min(recent.accessionNumber?.length || 0, parseInt(limit));

  for (let i = 0; i < count; i++) {
    const filing = {
      accessionNumber: recent.accessionNumber?.[i],
      form: recent.form?.[i],
      filingDate: recent.filingDate?.[i],
      reportDate: recent.reportDate?.[i],
      primaryDocument: recent.primaryDocument?.[i],
      url: `https://www.sec.gov/Archives/edgar/data/${paddedCik}/${recent.accessionNumber?.[i]?.replace(/-/g, '')}/${recent.primaryDocument?.[i]}`
    };
    if (!type || filing.form === type || filing.form?.includes(type)) {
      filings.push(filing);
    }
  }

  return res.json({ cik: paddedCik, name: data.name, filings, total: filings.length });
}

async function handleFacts(cik, res) {
  const paddedCik = cik.padStart(10, '0');

  const response = await fetch(`https://data.sec.gov/api/xbrl/companyfacts/CIK${paddedCik}.json`, {
    headers: { 'User-Agent': USER_AGENT, 'Accept': 'application/json' }
  });

  if (!response.ok) {
    return res.status(response.status).json({ error: `SEC API error: ${response.status}` });
  }

  return res.json(await response.json());
}

export const config = {
  api: { bodyParser: false }
};
