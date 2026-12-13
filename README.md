# ✈️ FlightDeal

אתר שמזהה טיסות זולות במיוחד, בחינם לגמרי: GitHub Actions מושך מחירים כל 6 שעות מ־Travelpayouts, שומר היסטוריית מחירים, משווה כל מחיר ל"מחיר הרגיל" (חציון), ומפרסם את הדילים ב־GitHub Pages.

## איך זה עובד

| שלב | קובץ |
|---|---|
| משיכת מחירים מ־Aviasales Data API (`v3/prices_for_dates`) – הכי זול לכל יעד, לכל חודש, ל־6 חודשים קדימה | `scripts/fetch-prices.mjs` |
| שמירת היסטוריה: מחיר מינימלי יומי לכל יעד+חודש, 60 יום אחורה | `data/history/<origin>.json` |
| מנוע דילים: מחיר נוכחי מול חציון ההיסטוריה (או חציון של חודשים אחרים לאותו יעד, כל עוד אין מספיק היסטוריה). דיל = זול ב־25% לפחות | `scripts/fetch-prices.mjs` |
| האתר: פילטרים (מוצא, יעד, חודש, מחיר, ישירה, סופ״ש) וכרטיסיות דילים | `public/` |
| הרצה אוטומטית + פרסום | `.github/workflows/update.yml` |

ההגדרות נמצאות ב־`config.json`: שדות מוצא (`origins`), מטבע, אחוז הנחה מינימלי ועוד.

## הקמה (פעם אחת, כ־15 דקות)

1. **Travelpayouts**: נרשמים ב־https://www.travelpayouts.com, מצטרפים לתוכנית של **Aviasales**, ובפרופיל (Profile → API token) מעתיקים את:
   - `API token`
   - `Partner ID` (המספר הזה הוא ה־marker שמשמש לעמלות)
2. **GitHub**: יוצרים ריפו חדש ומעלים אליו את התיקייה הזו.
3. בריפו: **Settings → Secrets and variables → Actions → New repository secret**:
   - `TP_TOKEN` = ה־API token
   - `TP_MARKER` = ה־Partner ID
4. **Settings → Pages → Source: GitHub Actions**.
5. **Actions → Update deals & deploy → Run workflow**. אחרי דקה-שתיים האתר עולה בכתובת `https://<user>.github.io/<repo>/`.

> בימים הראשונים ה"מחיר הרגיל" מחושב לפי חודשים אחרים לאותו יעד. אחרי כ־5 ימים של איסוף מתחילים לעבוד עם היסטוריה אמיתית, והזיהוי נהיה מדויק יותר.

## הרצה מקומית

```bash
npm run demo    # נתוני דמו, בלי מפתח
npm run serve   # http://localhost:8080

TP_TOKEN=xxx TP_MARKER=123 npm run fetch   # נתונים אמיתיים
```

## מגבלות ידועות
- ה־API של Travelpayouts מחזיר מחירים מ**מטמון** (חיפושים של משתמשים מהימים האחרונים) ולא מחיר חי, ולכן המחיר בפועל באתר ההזמנה יכול להיות שונה.
- אין סינון למחלקת עסקים: ה־endpoint הזה מחזיר רק מחלקת תיירים.
- התראות במייל עוד לא נבנו. שלב הבא אפשרי: Resend + טופס הרשמה.
