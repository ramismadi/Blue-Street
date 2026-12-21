# Where numbers come from, and how to trust them

## Four rules
1. **Two sources for any number that matters:** results, closing levels, rate odds.
   The official release counts as two.
2. **Check the date on the page.** Search brings old stories back as if new. Open the
   page and read its published date before using it.
3. **Never carry a number forward as new.** If you can't confirm it, leave the old one with
   its old date. The scripts keep that date for you.
4. **A number that doesn't fit is wrong until shown otherwise.** A big beat with no market move,
   or a "result" that is on a page before the release time, was written in advance.

## Results (calendar)
The official release first, else two of Reuters, AP, CNBC, Bloomberg, MarketWatch,
FXStreet, Investing.com.

| Country | Official source |
|---|---|
| US | bls.gov (inflation, jobs), bea.gov (growth, spending, PCE), census.gov (retail, trade, durable goods, homes), dol.gov (claims), eia.gov (oil stocks) |
| Euro area | ec.europa.eu/eurostat, destatis.de, insee.fr, ifo.de |
| UK | ons.gov.uk |
| Japan | stat.go.jp, cao.go.jp, boj.or.jp |
| Switzerland | bfs.admin.ch, seco.admin.ch |
| Canada | statcan.gc.ca |
| Australia, New Zealand | abs.gov.au, stats.govt.nz |
| Business surveys | spglobal.com (PMIs), ismworld.org |

- Compare like with like: month on month against month on month, the same version of
  "core", the same month. US core producer prices means without food and energy;
  another version also leaves out trade services.
- Forecasts come from the script (ForexFactory). It can miss an event or get a time
  wrong, so check the high-impact ones against the official schedule.
- Second-hand feeds such as FinancialJuice often credit the wrong person. Find
  the original.

## Prices
| What | Where to look | Watch out for |
|---|---|---|
| Currencies, dollar index | Reuters, Investing.com, CNBC, FXStreet, exchange-rates.org | the time on the quote; a "today" page can be yesterday's |
| Brent and US crude | the Reuters oil market report; its settlement price is final | sites that quote the next contract (Investing.com, Yahoo `BZ=F`) and the week when contracts roll; FuelDataPortal's "close" isn't the settlement; OilPriceAPI can be hours old |
| Gold | Reuters, Kitco, CNBC (spot, not futures) | futures run above spot |
| US yields | CNBC, MarketWatch, Reuters; the Treasury's daily table for closes | FRED is a day or more behind |

- Read Brent and US crude at the same moment. If the gap between them changes by more
  than $2.50, one is a different contract. The script refuses it until you check.
- Weekly moves are measured from Friday's close.
- Cross pairs are worked out by the script. Don't look them up.

## Rate odds
| Bank | Where |
|---|---|
| Fed | CME FedWatch as quoted by Reuters or CNBC; Investing.com's Fed monitor |
| ECB, Bank of England | LSEG prices as quoted by Reuters; ActionForex |
| Bank of Japan | Reuters, Nikkei |
| Bank of Canada | LSEG prices via Reuters |
| Australia | ASX rate tracker; ActionForex |
| New Zealand | Reuters poll, the big banks' calls. The bank's own site refuses bots, and we respect that |
| Switzerland | LSEG prices via Reuters; InvestingLive |

Every set of odds carries the date it was true. Older than 3 days: look again, or
leave the number out and say it in words.

## Old stories that keep coming back
Don't run any of these again unless a page dated within the last two days reports
something new:
- Tabtabai; Al Mayeda
- the US postponing strikes on Iranian power plants; US strikes on Qeshm Island
- the Supreme Court striking down tariffs; tariffs on 60 trading partners "from Friday"
- tariffs over Greenland
- the King Khalid airport, East-West pipeline or Shuqaiq attacks

Add a line when another one turns up. Remove it after three months.

## Times
Chicago is one hour behind New York all year. London, Frankfurt, Tokyo, Sydney and Wellington
change clocks on other dates or not at all, so for two or three weeks around March and
late October their releases land an hour off the usual Chicago time. Go by the time in
`data/calendar.json`; it is stored in UTC and is right.
