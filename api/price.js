// Same proxy as serve.py, for the hosted demo: /api/price returns the real
// HashKey Exchange HSK/USDT ticker so the hero card can show a live gap.
// If HashKey is unreachable the page falls back to its modelled feed.

const PRICE_URL = 'https://api-glb.hashkey.com/quote/v1/ticker/price?symbol=HSKUSDT';

module.exports = async (req, res) => {
  res.setHeader('cache-control', 'no-store');
  try {
    const upstream = await fetch(PRICE_URL, {
      headers: { accept: 'application/json', 'user-agent': 'Mozilla/5.0' },
    });
    const data = await upstream.json();
    const price = Number(Array.isArray(data) ? data[0] && data[0].p : NaN);
    if (!Number.isFinite(price)) throw new Error('no price in response');
    res.status(200).json({ price, source: 'HashKey Exchange', symbol: 'HSKUSDT' });
  } catch (err) {
    res.status(502).json({ error: String((err && err.message) || err) });
  }
};
