\
        import React, { useEffect, useMemo, useState } from "react";

        // ----- Utilities -----
        const americanToDecimal = (am) => {
          const n = Number(am);
          if (isNaN(n)) return NaN;
          return n > 0 ? 1 + n / 100 : 1 + 100 / Math.abs(n);
        };

        const toDec = (odds) => {
          if (typeof odds === "number") return odds;
          if (typeof odds === "string" && odds.includes("/")) {
            const [n, d] = odds.split("/").map(Number);
            return 1 + n / d;
          }
          if (typeof odds === "string") {
            const n = Number(odds);
            if (!isNaN(n)) return n;
          }
          return NaN;
        };

        const normalizeOdds = (o) =>
          typeof o === "string" && (o.startsWith("+") || o.startsWith("-"))
            ? americanToDecimal(o)
            : toDec(o);

        function computeTwoWayArb(a, b) {
          const x = a.priceDecimal;
          const y = b.priceDecimal;
          const inv = 1 / x + 1 / y;
          const edge = 1 - inv;
          if (edge <= 0) return null;
          const roi = edge;
          const splits = (bankroll) => {
            const stakeA = (bankroll * (1 / x)) / inv;
            const stakeB = (bankroll * (1 / y)) / inv;
            return { stakeA, stakeB, payout: stakeA * x, roi };
          };
          return { inv, roi, splits };
        }

        function computeThreeWayArb(a, b, c) {
          const inv = 1 / a.priceDecimal + 1 / b.priceDecimal + 1 / c.priceDecimal;
          const edge = 1 - inv;
          if (edge <= 0) return null;
          const splits = (bankroll) => {
            const stakeA = (bankroll * (1 / a.priceDecimal)) / inv;
            const stakeB = (bankroll * (1 / b.priceDecimal)) / inv;
            const stakeC = (bankroll * (1 / c.priceDecimal)) / inv;
            return { stakeA, stakeB, stakeC, payout: stakeA * a.priceDecimal, roi: edge };
          };
          return { inv, roi: edge, splits };
        }

        // ----- Mock data -----
        const seedGames = () => [
          {
            id: "nhl-1",
            sport: "Hockey",
            league: "NHL",
            kickoff: new Date(Date.now() + 1000 * 60 * 60 * 6).toISOString(),
            teams: { away: "Toronto Maple Leafs", home: "Montréal Canadiens" },
            markets: {
              moneyline: [
                { book: "Bet365", side: "TOR", price: "+105" },
                { book: "FanDuel", side: "TOR", price: "+110" },
                { book: "theScore Bet", side: "MTL", price: "-115" },
                { book: "FanDuel", side: "MTL", price: "-112" }
              ],
            },
          },
          {
            id: "soc-1",
            sport: "Soccer",
            league: "MLS",
            kickoff: new Date(Date.now() + 1000 * 60 * 60 * 3).toISOString(),
            teams: { away: "Toronto FC", home: "NYCFC" },
            markets: {
              threeway: [
                { book: "Bet365", side: "TFC", price: "+210" },
                { book: "Bet365", side: "Draw", price: "+240" },
                { book: "Bet365", side: "NYC", price: "+130" },
                { book: "FanDuel", side: "TFC", price: "+205" },
                { book: "theScore Bet", side: "NYC", price: "+128" }
              ]
            }
          }
        ];

        const jitterPrice = (am) => {
          const n = Number(am.replace("+", ""));
          const delta = Math.random() < 0.5 ? -1 : 1;
          const step = Math.random() < 0.6 ? 5 : 10;
          const j = n + delta * step;
          return (j > 0 ? "+" : "") + j;
        };

        const jitterGames = (games) =>
          games.map((g) => ({
            ...g,
            markets: Object.fromEntries(
              Object.entries(g.markets).map(([k, arr]) => [
                k,
                arr.map((m) => ({ ...m, price: m.price.startsWith("+") || m.price.startsWith("-") ? jitterPrice(m.price) : m.price })),
              ])
            ),
          }));

        export default function App() {
          const [games, setGames] = useState(seedGames());
          const [bankroll, setBankroll] = useState(100);
          const [minROI, setMinROI] = useState(0.01);
          const [marketType, setMarketType] = useState("any");
          const [auto, setAuto] = useState(true);

          useEffect(() => {
            if (!auto) return;
            const id = setInterval(() => setGames((g) => jitterGames(g)), 4000);
            return () => clearInterval(id);
          }, [auto]);

          const rows = useMemo(() => {
            const list = [];
            for (const g of games) {
              if (g.markets.moneyline && (marketType === "any" || marketType === "moneyline")) {
                // group by side and find best price per side
                const sides = {};
                for (const m of g.markets.moneyline) {
                  const key = m.side;
                  const dec = normalizeOdds(m.price);
                  if (!sides[key] || dec > sides[key].priceDecimal) sides[key] = { ...m, priceDecimal: dec };
                }
                const keys = Object.keys(sides);
                if (keys.length >= 2) {
                  // take two best opposing sides
                  const [aKey, bKey] = keys.slice(0,2);
                  const arb = computeTwoWayArb(sides[aKey], sides[bKey]);
                  if (arb && arb.roi >= minROI) {
                    const s = arb.splits(bankroll);
                    list.push({ game: g, market: "Moneyline", sides: [sides[aKey], sides[bKey]], roi: arb.roi, stakes: [s.stakeA, s.stakeB], payout: s.payout });
                  }
                }
              }

              if (g.markets.threeway && (marketType === "any" || marketType === "threeway")) {
                const sides = {};
                for (const m of g.markets.threeway) {
                  const key = m.side;
                  const dec = normalizeOdds(m.price);
                  if (!sides[key] || dec > sides[key].priceDecimal) sides[key] = { ...m, priceDecimal: dec };
                }
                const keys = Object.keys(sides);
                if (keys.length === 3) {
                  const [a,b,c] = keys.map(k => sides[k]);
                  const arb = computeThreeWayArb(a,b,c);
                  if (arb && arb.roi >= minROI) {
                    const s = arb.splits(bankroll);
                    list.push({ game: g, market: "3-Way", sides: [a,b,c], roi: arb.roi, stakes: [s.stakeA, s.stakeB, s.stakeC], payout: s.payout });
                  }
                }
              }
            }
            return list.sort((x,y) => y.roi - x.roi);
          }, [games, marketType, bankroll, minROI]);

          return (
            <div className="app">
              <header className="header">
                <div className="title">ArbRadar Canada</div>
                <div className="subtitle">Prototype — Bet365 • FanDuel • theScore Bet</div>
              </header>

              <main className="container">
                <section className="controls">
                  <label>Bankroll: $
                    <input type="number" value={bankroll} onChange={(e)=> setBankroll(Number(e.target.value))} min={10} />
                  </label>
                  <label>Min ROI:
                    <input type="range" min={0} max={0.06} step={0.005} value={minROI} onChange={(e)=> setMinROI(Number(e.target.value))} />
                    <span>{(minROI*100).toFixed(2)}%</span>
                  </label>
                  <label>Market:
                    <select value={marketType} onChange={(e)=> setMarketType(e.target.value)}>
                      <option value="any">Any</option>
                      <option value="moneyline">Moneyline</option>
                      <option value="threeway">3-Way</option>
                    </select>
                  </label>
                  <label>Auto refresh:
                    <input type="checkbox" checked={auto} onChange={e=> setAuto(e.target.checked)} />
                  </label>
                </section>

                <section className="results">
                  <div className="info">Showing {rows.length} opportunities</div>
                  {rows.length === 0 && <div className="no">No current arbs — try lowering min ROI.</div>}
                  {rows.map((r, idx) => (
                    <div key={idx} className="card">
                      <div className="card-header">
                        <div>{r.game.sport} • {r.game.league}</div>
                        <div className="roi">ROI {(r.roi*100).toFixed(2)}%</div>
                      </div>
                      <div className="teams">{r.game.teams.away} @ {r.game.teams.home}</div>
                      <div className="market">{r.market}</div>

                      <div className="sides">
                        {r.sides.map((s,i) => (
                          <div className="side" key={i}>
                            <div className="side-name">{s.side}</div>
                            <div className="side-price">{s.price}</div>
                            <div className="side-book">{s.book}</div>
                            <div className="side-stake">Stake: ${r.stakes[i]?.toFixed(2) ?? '-'}</div>
                          </div>
                        ))}
                      </div>

                      <div className="card-footer">Bankroll ${bankroll.toFixed(2)} — Payout ≈ ${r.payout.toFixed(2)}</div>
                    </div>
                  ))}
                </section>
              </main>
            </div>
          );
        }
