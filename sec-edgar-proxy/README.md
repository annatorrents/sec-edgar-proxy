# SEC EDGAR API Proxy

A production-ready proxy server for accessing SEC EDGAR data from browser applications. Bypasses CORS restrictions and handles SEC's User-Agent requirements.

## Quick Deploy

### Option 1: Vercel (Recommended - Free)

```bash
# Install Vercel CLI
npm i -g vercel

# Deploy
cd sec-edgar-proxy
vercel

# That's it! You'll get a URL like: https://sec-edgar-proxy.vercel.app
```

### Option 2: Railway (Free tier)

1. Push to GitHub
2. Go to [railway.app](https://railway.app)
3. New Project → Deploy from GitHub
4. Select this repo
5. Done!

### Option 3: Render (Free tier)

1. Push to GitHub
2. Go to [render.com](https://render.com)
3. New → Web Service
4. Connect your repo
5. Build Command: `npm install`
6. Start Command: `npm start`

### Option 4: Local Development

```bash
npm install
npm start
# Server runs at http://localhost:3001
```

## API Endpoints

### Search Companies

```
GET /api/sec/search?q=johnson

Response:
{
  "query": "johnson",
  "results": [
    { "cik": "0000310158", "ticker": "JNJ", "name": "JOHNSON & JOHNSON" },
    ...
  ],
  "total": 5
}
```

### Get Company Info

```
GET /api/sec/company/0000310158

Response:
{
  "cik": "310158",
  "name": "JOHNSON & JOHNSON",
  "tickers": ["JNJ"],
  "sicDescription": "PHARMACEUTICAL PREPARATIONS",
  "filings": { "recent": {...}, "total": 1234 }
}
```

### Get Company Filings

```
GET /api/sec/filings/0000310158?type=10-K&limit=5

Response:
{
  "cik": "0000310158",
  "name": "JOHNSON & JOHNSON",
  "filings": [
    {
      "form": "10-K",
      "filingDate": "2024-02-21",
      "url": "https://www.sec.gov/Archives/..."
    }
  ]
}
```

### Get Company Financial Facts

```
GET /api/sec/facts/0000310158

Response:
{
  "cik": 310158,
  "entityName": "JOHNSON & JOHNSON",
  "facts": {
    "us-gaap": {
      "Assets": {...},
      "Revenue": {...}
    }
  }
}
```

## Pharma Company CIKs

| Company | CIK | Ticker |
|---------|-----|--------|
| Johnson & Johnson | 0000310158 | JNJ |
| Pfizer | 0000078003 | PFE |
| Eli Lilly | 0000059478 | LLY |
| Merck | 0000310158 | MRK |
| AbbVie | 0001551152 | ABBV |
| Bristol-Myers Squibb | 0000014272 | BMY |
| Amgen | 0000318154 | AMGN |
| Gilead | 0000882095 | GILD |

## Using in Metly

Update your frontend to call your proxy instead of SEC directly:

```javascript
// Before (blocked by CORS)
fetch('https://data.sec.gov/submissions/CIK0000310158.json')

// After (works!)
fetch('https://your-proxy.vercel.app/api/sec/company/0000310158')
```

### Integration Example

```javascript
const SEC_PROXY_URL = 'https://your-proxy.vercel.app';

async function fetchSECFilings(query) {
  // Search for company
  const searchRes = await fetch(`${SEC_PROXY_URL}/api/sec/search?q=${query}`);
  const { results } = await searchRes.json();

  if (results.length === 0) return [];

  // Get filings for first match
  const cik = results[0].cik;
  const filingsRes = await fetch(`${SEC_PROXY_URL}/api/sec/filings/${cik}?type=10-K&limit=5`);
  const { filings } = await filingsRes.json();

  return filings.map(f => ({
    id: f.accessionNumber,
    title: `${results[0].name} - ${f.form}`,
    type: f.form,
    date: f.filingDate,
    source: 'SEC EDGAR',
    url: f.url,
    live: true
  }));
}
```

## Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `PORT` | Server port | 3001 |
| `SEC_USER_AGENT` | Required by SEC | Metly Intelligence... |
| `ALLOWED_ORIGINS` | CORS origins (comma-separated) | localhost |

## SEC Requirements

1. **User-Agent Header**: SEC requires a User-Agent with company name and contact email
2. **Rate Limiting**: Maximum 10 requests per second
3. **Fair Access**: Don't crawl excessively

## License

MIT
