/**
 * SEC EDGAR Proxy Server
 *
 * This server proxies requests to SEC EDGAR API to bypass CORS restrictions.
 * Deploy to Vercel, Railway, Render, or any Node.js host.
 *
 * SEC Requirements:
 * - Must include User-Agent with company name and contact email
 * - Max 10 requests per second
 * - Be respectful of their servers
 */

const express = require('express');
const cors = require('cors');
const rateLimit = require('express-rate-limit');

const app = express();
const PORT = process.env.PORT || 3001;

// Your company info (SEC requires this)
const USER_AGENT = process.env.SEC_USER_AGENT || 'Metly Intelligence Platform contact@metly.ai';

// Enable CORS for your frontend
app.use(cors({
  origin: process.env.ALLOWED_ORIGINS?.split(',') || ['http://localhost:3000', 'http://localhost:5173', 'https://your-app.vercel.app'],
  methods: ['GET'],
}));

// Rate limiting (SEC allows max 10 req/sec)
const limiter = rateLimit({
  windowMs: 1000, // 1 second
  max: 10, // 10 requests per second
  message: { error: 'Rate limit exceeded. SEC allows max 10 requests/second.' }
});
app.use(limiter);

// Cache to reduce API calls (in-memory, use Redis for production)
const cache = new Map();
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

function getCached(key) {
  const item = cache.get(key);
  if (item && Date.now() - item.timestamp < CACHE_TTL) {
    return item.data;
  }
  cache.delete(key);
  return null;
}

function setCache(key, data) {
  cache.set(key, { data, timestamp: Date.now() });
}

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'sec-edgar-proxy' });
});

/**
 * GET /api/sec/company/:cik
 * Get company filings and info by CIK number
 *
 * Example: /api/sec/company/0000310158 (Johnson & Johnson)
 */
app.get('/api/sec/company/:cik', async (req, res) => {
  try {
    const { cik } = req.params;
    const paddedCik = cik.padStart(10, '0');
    const cacheKey = `company-${paddedCik}`;

    // Check cache
    const cached = getCached(cacheKey);
    if (cached) {
      return res.json({ ...cached, _cached: true });
    }

    const url = `https://data.sec.gov/submissions/CIK${paddedCik}.json`;

    const response = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        'Accept': 'application/json',
      }
    });

    if (!response.ok) {
      return res.status(response.status).json({
        error: `SEC API error: ${response.status}`,
        message: response.statusText
      });
    }

    const data = await response.json();

    // Transform for easier consumption
    const result = {
      cik: data.cik,
      name: data.name,
      sic: data.sic,
      sicDescription: data.sicDescription,
      tickers: data.tickers,
      exchanges: data.exchanges,
      ein: data.ein,
      fiscalYearEnd: data.fiscalYearEnd,
      stateOfIncorporation: data.stateOfIncorporation,
      filings: {
        recent: data.filings?.recent || {},
        total: data.filings?.files?.length || 0
      }
    };

    setCache(cacheKey, result);
    res.json(result);

  } catch (error) {
    console.error('SEC API Error:', error);
    res.status(500).json({ error: 'Failed to fetch from SEC', message: error.message });
  }
});

/**
 * GET /api/sec/filings/:cik
 * Get recent filings for a company
 *
 * Query params:
 * - type: Filter by form type (10-K, 10-Q, 8-K, etc.)
 * - limit: Number of results (default 20)
 */
app.get('/api/sec/filings/:cik', async (req, res) => {
  try {
    const { cik } = req.params;
    const { type, limit = 20 } = req.query;
    const paddedCik = cik.padStart(10, '0');

    const url = `https://data.sec.gov/submissions/CIK${paddedCik}.json`;

    const response = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        'Accept': 'application/json',
      }
    });

    if (!response.ok) {
      return res.status(response.status).json({ error: `SEC API error: ${response.status}` });
    }

    const data = await response.json();
    const recent = data.filings?.recent || {};

    // Build filings array
    let filings = [];
    const count = Math.min(recent.accessionNumber?.length || 0, parseInt(limit));

    for (let i = 0; i < count; i++) {
      const filing = {
        accessionNumber: recent.accessionNumber?.[i],
        form: recent.form?.[i],
        filingDate: recent.filingDate?.[i],
        reportDate: recent.reportDate?.[i],
        primaryDocument: recent.primaryDocument?.[i],
        primaryDocDescription: recent.primaryDocDescription?.[i],
        url: `https://www.sec.gov/Archives/edgar/data/${paddedCik}/${recent.accessionNumber?.[i]?.replace(/-/g, '')}/${recent.primaryDocument?.[i]}`
      };

      // Filter by type if specified
      if (!type || filing.form === type || filing.form?.includes(type)) {
        filings.push(filing);
      }
    }

    res.json({
      cik: paddedCik,
      name: data.name,
      filings,
      total: filings.length
    });

  } catch (error) {
    console.error('SEC Filings Error:', error);
    res.status(500).json({ error: 'Failed to fetch filings', message: error.message });
  }
});

/**
 * GET /api/sec/search
 * Search for companies by name or ticker
 *
 * Query params:
 * - q: Search query (company name or ticker)
 */
app.get('/api/sec/search', async (req, res) => {
  try {
    const { q } = req.query;

    if (!q || q.length < 2) {
      return res.status(400).json({ error: 'Query must be at least 2 characters' });
    }

    // SEC company tickers endpoint
    const url = 'https://www.sec.gov/files/company_tickers.json';
    const cacheKey = 'company-tickers';

    let tickers = getCached(cacheKey);

    if (!tickers) {
      const response = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT }
      });

      if (!response.ok) {
        return res.status(response.status).json({ error: 'Failed to fetch company list' });
      }

      tickers = await response.json();
      setCache(cacheKey, tickers);
    }

    // Search by ticker or name
    const query = q.toLowerCase();
    const results = Object.values(tickers)
      .filter(company =>
        company.ticker?.toLowerCase().includes(query) ||
        company.title?.toLowerCase().includes(query)
      )
      .slice(0, 20)
      .map(company => ({
        cik: String(company.cik_str).padStart(10, '0'),
        ticker: company.ticker,
        name: company.title
      }));

    res.json({ query: q, results, total: results.length });

  } catch (error) {
    console.error('SEC Search Error:', error);
    res.status(500).json({ error: 'Search failed', message: error.message });
  }
});

/**
 * GET /api/sec/facts/:cik
 * Get company facts (financial data) by CIK
 */
app.get('/api/sec/facts/:cik', async (req, res) => {
  try {
    const { cik } = req.params;
    const paddedCik = cik.padStart(10, '0');

    const url = `https://data.sec.gov/api/xbrl/companyfacts/CIK${paddedCik}.json`;

    const response = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        'Accept': 'application/json',
      }
    });

    if (!response.ok) {
      return res.status(response.status).json({ error: `SEC API error: ${response.status}` });
    }

    const data = await response.json();
    res.json(data);

  } catch (error) {
    console.error('SEC Facts Error:', error);
    res.status(500).json({ error: 'Failed to fetch company facts', message: error.message });
  }
});

// Start server
app.listen(PORT, () => {
  console.log(`🚀 SEC EDGAR Proxy running on port ${PORT}`);
  console.log(`   User-Agent: ${USER_AGENT}`);
  console.log(`   Endpoints:`);
  console.log(`   - GET /api/sec/search?q=johnson`);
  console.log(`   - GET /api/sec/company/:cik`);
  console.log(`   - GET /api/sec/filings/:cik?type=10-K`);
  console.log(`   - GET /api/sec/facts/:cik`);
});

module.exports = app;
