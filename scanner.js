/*
 * Kawakib Smart Document Reader v0.5
 * OCR + document classification + field extraction + direction inference.
 * This is a local rule-assisted reader, not a cloud generative-AI model.
 */
(function () {
  "use strict";

  const SCRIPT_URLS = {
    pdf: "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js",
    tesseract: "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js"
  };
  let pdfPromise = null;
  let tesseractPromise = null;
  let workerPromise = null;

  const MONTHS = {
    JAN:"01", JANUARY:"01", FEB:"02", FEBRUARY:"02", MAR:"03", MARCH:"03",
    APR:"04", APRIL:"04", MAY:"05", MEI:"05", JUN:"06", JUNE:"06",
    JUL:"07", JULY:"07", AGU:"08", AUG:"08", AUGUST:"08",
    SEP:"09", SEPT:"09", SEPTEMBER:"09", OKT:"10", OCT:"10", OCTOBER:"10",
    NOV:"11", NOVEMBER:"11", DES:"12", DEC:"12", DECEMBER:"12"
  };
  const SAUDI_AIRPORTS = new Set(["JED","MED","RUH","DMM","AHB","TIF","ELQ","GIZ","TUU","HAS","ULH","YNB"]);
  const AIRPORT_NAMES = {
    JED:"Jeddah", MED:"Madinah", RUH:"Riyadh", DMM:"Dammam",
    CAI:"Cairo", HRG:"Hurghada", SSH:"Sharm El Sheikh", LXR:"Luxor",
    CGK:"Jakarta", DPS:"Denpasar", KUL:"Kuala Lumpur", SIN:"Singapore",
    IST:"Istanbul", DOH:"Doha", AUH:"Abu Dhabi", DXB:"Dubai",
    MCT:"Muscat", SLL:"Salalah", AMM:"Amman", HBE:"Alexandria"
  };
  const CITY_CODES = {
    JEDDAH:"JED", MADINAH:"MED", MEDINA:"MED", RIYADH:"RUH", DAMMAM:"DMM",
    CAIRO:"CAI", JAKARTA:"CGK", DENPASAR:"DPS", "KUALA LUMPUR":"KUL",
    SINGAPORE:"SIN", ISTANBUL:"IST", DOHA:"DOH", MUSCAT:"MCT", SALALAH:"SLL"
  };

  function loadScript(url, ready) {
    if (ready()) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      const existing = Array.from(document.scripts).find(function (script) { return script.src === url; });
      if (existing) {
        existing.addEventListener("load", resolve, { once: true });
        existing.addEventListener("error", reject, { once: true });
        return;
      }
      const script = document.createElement("script");
      script.src = url;
      script.async = true;
      script.onload = resolve;
      script.onerror = function () { reject(new Error("Library pembaca dokumen gagal dimuat. Periksa koneksi internet.")); };
      document.head.appendChild(script);
    });
  }

  function loadPDF() {
    if (!pdfPromise) {
      pdfPromise = loadScript(SCRIPT_URLS.pdf, function () { return !!window.pdfjsLib; }).then(function () {
        if (window.pdfjsLib && window.pdfjsLib.GlobalWorkerOptions) {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
        }
        return window.pdfjsLib;
      });
    }
    return pdfPromise;
  }

  function loadTesseract() {
    if (!tesseractPromise) {
      tesseractPromise = loadScript(SCRIPT_URLS.tesseract, function () { return !!window.Tesseract; }).then(function () {
        if (!window.Tesseract) throw new Error("Mesin OCR tidak tersedia.");
        return window.Tesseract;
      });
    }
    return tesseractPromise;
  }

  async function getWorker(onProgress) {
    if (!workerPromise) {
      workerPromise = loadTesseract().then(function (Tesseract) {
        return Tesseract.createWorker("eng", 1, {
          logger: function (message) {
            if (onProgress && message && message.status) {
              onProgress({ stage: "OCR " + message.status, percent: typeof message.progress === "number" ? Math.round(message.progress * 100) : 0 });
            }
          }
        });
      }).catch(function (error) {
        workerPromise = null;
        throw error;
      });
    }
    return workerPromise;
  }

  function cleanText(text) {
    return String(text || "").replace(/\r/g, "\n").replace(/[\t ]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  }

  async function ocrImage(imageLike, onProgress) {
    const worker = await getWorker(onProgress);
    const result = await worker.recognize(imageLike);
    return cleanText(result && result.data ? result.data.text : "");
  }

  async function readPDF(file, onProgress) {
    const pdfjs = await loadPDF();
    const buffer = await file.arrayBuffer();
    const pdf = await pdfjs.getDocument({ data: buffer }).promise;
    const textParts = [];
    const pageCount = Math.min(pdf.numPages, 12);

    for (let pageNo = 1; pageNo <= pageCount; pageNo += 1) {
      if (onProgress) onProgress({ stage: "Membaca teks PDF halaman " + pageNo, percent: Math.round((pageNo / pageCount) * 35) });
      const page = await pdf.getPage(pageNo);
      const content = await page.getTextContent();
      const pageText = content.items.map(function (item) { return item.str || ""; }).join(" ");
      if (pageText.trim()) textParts.push(pageText);
    }

    let text = cleanText(textParts.join("\n"));
    if (text.length < 45) {
      const scannedParts = [];
      for (let pageNo = 1; pageNo <= Math.min(pdf.numPages, 4); pageNo += 1) {
        const page = await pdf.getPage(pageNo);
        const viewport = page.getViewport({ scale: 1.65 });
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const context = canvas.getContext("2d", { willReadFrequently: true });
        await page.render({ canvasContext: context, viewport: viewport }).promise;
        if (onProgress) onProgress({ stage: "OCR halaman PDF " + pageNo, percent: 40 + Math.round((pageNo / Math.min(pdf.numPages, 4)) * 45) });
        scannedParts.push(await ocrImage(canvas, onProgress));
        canvas.width = 1;
        canvas.height = 1;
      }
      text = cleanText(scannedParts.join("\n"));
    }
    return text;
  }

  function normalizeMRZLines(text) {
    return String(text || "").toUpperCase().split(/\n/).map(function (line) {
      return line.replace(/[^A-Z0-9<]/g, "");
    }).filter(function (line) { return line.length >= 28; });
  }

  function formatMRZDate(value, kind) {
    if (!/^\d{6}$/.test(value || "")) return "";
    const yy = Number(value.slice(0, 2));
    const mm = value.slice(2, 4);
    const dd = value.slice(4, 6);
    const year = kind === "birth" ? (yy > 30 ? 1900 + yy : 2000 + yy) : (yy >= 70 ? 1900 + yy : 2000 + yy);
    return String(year) + "-" + mm + "-" + dd;
  }

  function parseMRZ(text) {
    const lines = normalizeMRZLines(text);
    let first = lines.find(function (line) { return line.startsWith("P<") && line.length >= 35; });
    let second = "";
    if (first) {
      const index = lines.indexOf(first);
      second = lines.slice(index + 1).find(function (line) { return line.length >= 35 && /^[A-Z0-9<]+$/.test(line); }) || "";
    }
    if (!first || !second) return {};
    first = first.padEnd(44, "<").slice(0, 44);
    second = second.padEnd(44, "<").slice(0, 44);
    const nameParts = first.slice(5).split("<<");
    const surname = (nameParts[0] || "").replace(/</g, " ").trim();
    const givenNames = nameParts.slice(1).join(" ").replace(/</g, " ").trim();
    const name = [givenNames, surname].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
    const passportNumber = second.slice(0, 9).replace(/</g, "").trim();
    const nationality = second.slice(10, 13).replace(/</g, "").trim();
    const birthDate = formatMRZDate(second.slice(13, 19), "birth");
    const sexCode = second.slice(20, 21);
    const expiryDate = formatMRZDate(second.slice(21, 27), "expiry");
    return {
      name: name, passportNumber: passportNumber, nationality: nationality,
      dateOfBirth: birthDate, sex: sexCode === "M" ? "Laki-laki" : sexCode === "F" ? "Perempuan" : "",
      passportExpiry: expiryDate, mrzFound: true
    };
  }

  function normalizeName(value) {
    return String(value || "").toUpperCase().replace(/\([^)]*\)/g, " ").replace(/[^A-Z ]/g, " ").replace(/\s+/g, " ").trim();
  }

  function findPassengerNames(text) {
    const source = String(text || "").toUpperCase();
    const names = [];
    let match;

    const firstLast = /([A-Z][A-Z .'-]{1,})\s*\(FIRST\s*NAME\)\s*([A-Z][A-Z .'-]{1,})\s*\(LAST\s*NAME\)/g;
    while ((match = firstLast.exec(source))) {
      const name = normalizeName(match[1] + " " + match[2]);
      if (name.split(" ").length >= 2 && name.length >= 5) names.push(name);
    }

    const labelPatterns = [
      /(?:PASSENGER\s*NAME|NAME\s*OF\s*PASSENGER|PAX\s*NAME|NAMA\s*PENUMPANG|PASSENGER|PAX)\s*[:#\-]?\s*([A-Z][A-Z .,'\-]{4,})/g,
      /(?:SURNAME|LAST\s*NAME)\s*[:#\-]?\s*([A-Z][A-Z .,'\-]{2,})/g
    ];
    labelPatterns.forEach(function (pattern) {
      while ((match = pattern.exec(source))) {
        const candidate = normalizeName(match[1].replace(/\b(?:TICKET|FLIGHT|DATE|BOOKING|REFERENCE|ECONOMY|BUSINESS|FIRST NAME|LAST NAME)\b.*$/i, ""));
        if (candidate.split(" ").length >= 2 && candidate.length >= 5) names.push(candidate);
      }
    });

    const lines = cleanText(text).split("\n").map(function (line) { return line.trim(); }).filter(Boolean);
    lines.forEach(function (line) {
      const trip = line.toUpperCase().match(/^([A-Z][A-Z .'-]{2,})\s*\(FIRST\s*NAME\)\s*([A-Z][A-Z .'-]{2,})\s*\(LAST\s*NAME\)/);
      if (trip) names.push(normalizeName(trip[1] + " " + trip[2]));
    });

    return Array.from(new Set(names)).filter(function (name) {
      return !/^(PASSENGER NAME|NAME OF PASSENGER|BOOKING REFERENCE|FLIGHT INFORMATION)$/.test(name);
    });
  }

  function findName(text) {
    const names = findPassengerNames(text);
    if (names.length) return names[0];
    const lines = cleanText(text).split("\n").map(function (line) { return line.trim(); }).filter(Boolean);
    const patterns = [
      /(?:PASSENGER\s*NAME|NAME\s*OF\s*PASSENGER|PAX\s*NAME|NAMA\s*PENUMPANG|PASSENGER|PAX|NAME)\s*[:#\-]?\s*([A-Z][A-Z .,'\-]{4,})/i,
      /(?:SURNAME|LAST\s*NAME)\s*[:#\-]?\s*([A-Z][A-Z .,'\-]{2,})/i
    ];
    for (const line of lines) {
      for (const pattern of patterns) {
        const match = line.match(pattern);
        if (match && match[1]) {
          const candidate = normalizeName(match[1].replace(/\b(?:TICKET|FLIGHT|DATE|BOOKING|REFERENCE|ECONOMY|BUSINESS)\b.*$/i, ""));
          if (candidate.split(" ").length >= 2 && candidate.length >= 5) return candidate;
        }
      }
    }
    return "";
  }

  function parseDateTokens(text) {
    const source = String(text || "").toUpperCase();
    const found = [];
    let match;

    const iso = /\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/g;
    while ((match = iso.exec(source))) {
      found.push(match[1] + "-" + String(Number(match[2])).padStart(2,"0") + "-" + String(Number(match[3])).padStart(2,"0"));
    }

    const numeric = /\b(\d{1,2})[\/.-](\d{1,2})[\/.-](20\d{2}|\d{2})\b/g;
    while ((match = numeric.exec(source))) {
      let day = Number(match[1]), month = Number(match[2]);
      const year = match[3].length === 2 ? "20" + match[3] : match[3];
      if (month > 12 && day <= 12) { const temp = month; month = day; day = temp; }
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        found.push(year + "-" + String(month).padStart(2,"0") + "-" + String(day).padStart(2,"0"));
      }
    }

    const named = /\b(\d{1,2})[\s\-]+(JAN|JANUARY|FEB|FEBRUARY|MAR|MARCH|APR|APRIL|MAY|MEI|JUN|JUNE|JUL|JULY|AGU|AUG|AUGUST|SEP|SEPT|SEPTEMBER|OKT|OCT|OCTOBER|NOV|NOVEMBER|DES|DEC|DECEMBER)[A-Z]*[\s,\-]+(20\d{2}|\d{2})\b/g;
    while ((match = named.exec(source))) {
      const monthKey = match[2].startsWith("SEPT") ? "SEP" : match[2].slice(0,3);
      const month = MONTHS[match[2]] || MONTHS[monthKey];
      const year = match[3].length === 2 ? "20" + match[3] : match[3];
      found.push(year + "-" + month + "-" + String(Number(match[1])).padStart(2,"0"));
    }

    const monthFirst = /\b(JANUARY|JAN|FEBRUARY|FEB|MARCH|MAR|APRIL|APR|MAY|JUNE|JUN|JULY|JUL|AUGUST|AUG|SEPTEMBER|SEP|OCTOBER|OCT|NOVEMBER|NOV|DECEMBER|DEC)\s+(\d{1,2}),?\s+(20\d{2})\b/g;
    while ((match = monthFirst.exec(source))) {
      const month = MONTHS[match[1]];
      found.push(match[3] + "-" + month + "-" + String(Number(match[2])).padStart(2,"0"));
    }
    return Array.from(new Set(found));
  }

  function parseTimes(text) {
    const matches = String(text || "").match(/\b(?:[01]?\d|2[0-3])[:.][0-5]\d\b/g) || [];
    return Array.from(new Set(matches.map(function (value) {
      const parts = value.replace(".", ":").split(":");
      return String(Number(parts[0])).padStart(2,"0") + ":" + parts[1];
    })));
  }

  function findRoutes(text) {
    const source = String(text || "").toUpperCase();
    const routes = [];
    let match;
    const pattern = /\b([A-Z]{3}|JEDDAH|MADINAH|MEDINA|RIYADH|DAMMAM|CAIRO|JAKARTA|DENPASAR|ISTANBUL|DOHA|MUSCAT|SALALAH)\s*(?:-|–|—|→|TO|>)\s*([A-Z]{3}|JEDDAH|MADINAH|MEDINA|RIYADH|DAMMAM|CAIRO|JAKARTA|DENPASAR|ISTANBUL|DOHA|MUSCAT|SALALAH)\b/g;
    while ((match = pattern.exec(source))) {
      const from = CITY_CODES[match[1]] || match[1];
      const to = CITY_CODES[match[2]] || match[2];
      const route = { from: from, to: to };
      if (!routes.some(function (item) { return item.from === route.from && item.to === route.to; })) routes.push(route);
    }
    return routes;
  }

  function inferDirection(route, context, filename) {
    const nearby = String(context || "").toLowerCase();
    const file = String(filename || "").toLowerCase();
    if (route) {
      if (SAUDI_AIRPORTS.has(route.to) && !SAUDI_AIRPORTS.has(route.from)) return "arrival";
      if (SAUDI_AIRPORTS.has(route.from) && !SAUDI_AIRPORTS.has(route.to)) return "departure";
    }
    if (/\b(arrival|arrive|kedatangan|tiba|to saudi|into saudi)\b|تاريخ الوصول|رقم رحلة الوصول|وقت وصول الرحلة|وصول/.test(nearby)) return "arrival";
    if (/\b(departure|depart|return|kepulangan|pulang|from saudi|outbound)\b|تاريخ المغادرة|رقم رحلة المغادرة|وقت مغادرة الرحلة|مغادرة/.test(nearby)) return "departure";
    if (/\b(return|pulang|kepulangan|returning|return-ticket)\b/.test(file)) return "departure";
    if (/\b(arrival|kedatangan|tiba|inbound|berangkat|outbound-ticket)\b/.test(file)) return "arrival";
    return "unknown";
  }

  function airportName(code) {
    return AIRPORT_NAMES[code] || code || "";
  }

  function airportFromContext(context) {
    const value = String(context || "").toUpperCase();
    if (/مطار\s*(?:ال)?(?:مدينة|المدينة)|MADINAH|MEDINA|\\bMED\\b/.test(value)) return "Madinah";
    if (/مطار\s*(?:ال)?جدة|JEDDAH|\\bJED\\b/.test(value)) return "Jeddah";
    const codes = Object.keys(AIRPORT_NAMES);
    for (let index = 0; index < codes.length; index += 1) {
      if (new RegExp("\\b" + codes[index] + "\\b").test(value)) return AIRPORT_NAMES[codes[index]];
    }
    return "";
  }

  function getFlightBlock(source, flight, position) {
    const labels = [];
    const pattern = /\b(?:arrival|departure|return|pulang|kepulangan|kedatangan)\b|تاريخ الوصول|تاريخ المغادرة/gi;
    let match;
    while ((match = pattern.exec(source))) labels.push({ index: match.index, end: pattern.lastIndex, label: match[0] });
    let start = -1;
    let end = Math.min(source.length, position + 260);
    labels.forEach(function (label, index) {
      if (label.index <= position) {
        start = label.index;
        const next = labels.slice(index + 1).find(function (item) { return item.index > position; });
        if (next) end = next.index;
      }
    });
    if (start >= 0) return source.slice(start, end);
    const lineStart = source.lastIndexOf("\\n", position);
    const lineEnd = source.indexOf("\\n", position);
    return source.slice(Math.max(0, lineStart), lineEnd < 0 ? source.length : lineEnd);
  }

  function extractFlightSegments(text, filename) {
    const source = String(text || "").toUpperCase();
    const flightNumbers = Array.from(new Set((source.match(/\b(?:SV|VF|QR|MS|TK|EK|EY|WY|GA|ID|JT|IU|OD|MH|SQ|UL|GF|FZ|XY|G9)\s?\d{2,4}\b/g) || []).map(function (item) { return item.replace(/\s/g, ""); })));
    const dates = parseDateTokens(source);
    const times = parseTimes(source);
    const routes = findRoutes(source);
    const lines = source.split(/\n/);
    const segments = [];

    flightNumbers.forEach(function (flight, index) {
      const pos = source.indexOf(flight);
      const context = source.slice(Math.max(0, pos - 180), Math.min(source.length, pos + 240));
      const localLine = lines.find(function (line) { return line.includes(flight); }) || "";
      const block = getFlightBlock(source, flight, pos);
      const route = routes[index] || routes[0] || null;
      const contextDates = parseDateTokens(block).concat(parseDateTokens(localLine)).concat(parseDateTokens(context));
      const contextTimes = parseTimes(block).concat(parseTimes(localLine)).concat(parseTimes(context));
      const direction = inferDirection(route, block + " " + localLine, filename);
      const airportCode = direction === "arrival" && route ? route.to : direction === "departure" && route ? route.from : "";
      segments.push({
        flightNumber: flight,
        date: contextDates[0] || dates[index] || dates[0] || "",
        time: contextTimes[0] || times[index] || times[0] || "",
        route: route ? route.from + " – " + route.to : "",
        fromCode: route ? route.from : "",
        toCode: route ? route.to : "",
        direction: direction,
        airport: airportName(airportCode) || airportFromContext(block) || airportFromContext(localLine) || airportFromContext(context)
      });
    });

    if (!segments.length && routes.length) {
      const route = routes[0];
      const direction = inferDirection(route, source, filename);
      const airportCode = direction === "arrival" ? route.to : direction === "departure" ? route.from : "";
      segments.push({
        flightNumber: "", date: dates[0] || "", time: times[0] || "",
        route: route.from + " – " + route.to,
        fromCode: route.from, toCode: route.to,
        direction: direction, airport: airportName(airportCode)
      });
    }
    return segments;
  }

  function parseHotelRecords(text) {
    const source = cleanText(text);
    const upper = source.toUpperCase();
    const starts = [];
    const marker = /(?:HOTEL(?:\s+(?:NAME|MECCA|MAKKAH|MADINAH|MEDINA))?\s*\d*\s*[:\-]\s*|PROPERTY\s*NAME\s*[:\-]\s*)/gi;
    let match;
    while ((match = marker.exec(source))) starts.push({ index: match.index, valueStart: marker.lastIndex });
    const blocks = [];

    if (starts.length) {
      starts.forEach(function (item, index) {
        const end = starts[index + 1] ? starts[index + 1].index : Math.min(source.length, item.valueStart + 900);
        blocks.push(source.slice(item.valueStart, end));
      });
    } else if (/HOTEL|AGREEMENT NUMBER|CHECK.?IN|DATE IN|PROPERTY/.test(upper)) {
      blocks.push(source);
    }

    return blocks.map(function (block) {
      const nameLine = block.split("\n").map(function (line) { return line.trim(); }).find(Boolean) || "";
      const name = nameLine.replace(/^(?:HOTEL(?:\s+(?:NAME|MECCA|MAKKAH|MADINAH|MEDINA))?\s*\d*\s*[:\-]\s*|PROPERTY\s*NAME\s*[:\-]\s*)/i, "").trim();
      const agreement = block.match(/(?:AGREEMENT\s*(?:NUMBER|NO\.?|#)?|AGREEMENT)\s*[:#\-]?\s*(\d{8,22})/i);
      const inMatch = block.match(/(?:DATE\s*IN|CHECK[\s-]*IN|CHECKIN|ARRIVAL\s*DATE)\s*[:#\-]?\s*([0-9]{1,2}[\s\/.-]+[A-Z0-9]{2,9}[\s,\/.-]+20?[0-9]{2,4}|20\d{2}-\d{1,2}-\d{1,2})/i);
      const outMatch = block.match(/(?:DATE\s*OUT|CHECK[\s-]*OUT|CHECKOUT|DEPARTURE\s*DATE)\s*[:#\-]?\s*([0-9]{1,2}[\s\/.-]+[A-Z0-9]{2,9}[\s,\/.-]+20?[0-9]{2,4}|20\d{2}-\d{1,2}-\d{1,2})/i);
      const guests = [];
      const guestMatch = block.match(/(?:LEAD\s*GUEST|GUEST(?:S)?(?:\s*NAME)?|ROOMING\s*LIST|PAX\s*NAME|PASSENGER\s*NAME)\s*[:\-]\s*([^\n]+)/i);
      if (guestMatch) {
        guestMatch[1].split(/[,;|]/).forEach(function (name) {
          const cleaned = normalizeName(name);
          if (cleaned.split(" ").length >= 2) guests.push(cleaned);
        });
      }
      const allDates = parseDateTokens(block);
      return {
        name: name,
        agreementNumber: agreement ? agreement[1] : "",
        checkIn: inMatch ? parseDateTokens(inMatch[1])[0] || "" : allDates[0] || "",
        checkOut: outMatch ? parseDateTokens(outMatch[1])[0] || "" : allDates[1] || "",
        guestNames: guests
      };
    }).filter(function (hotel) {
      return hotel.name || hotel.agreementNumber || hotel.checkIn || hotel.checkOut;
    });
  }

  function classifyDocument(text, filename, mrz, hotels, flightSegments) {
    const upper = String(text || "").toUpperCase();
    const file = String(filename || "").toLowerCase();
    const hasPassport = !!mrz.mrzFound || /PASSPORT|PASPOR|NATIONALITY|DATE OF BIRTH/.test(upper) || /passport|paspor/.test(file);
    const hasHotel = hotels.length > 0 || /HOTEL|AGREEMENT NUMBER|CHECK.?IN|DATE IN|PROPERTY/.test(upper) || /hotel|voucher/.test(file);
    const hasTicket = flightSegments.length > 0 || /E.?TICKET|ITINERARY|FLIGHT|BOARDING|AIRLINE|PASSENGER/.test(upper) || /ticket|tiket|flight|eticket/.test(file);
    const kinds = [hasPassport ? "passport" : "", hasTicket ? "ticket" : "", hasHotel ? "hotel" : ""].filter(Boolean);
    if (kinds.length > 1) return "mixed";
    return kinds[0] || "other";
  }

  function extractFields(text, fileName) {
    const clean = cleanText(text);
    const upper = clean.toUpperCase();
    const filename = String(fileName || "").toLowerCase();
    const mrz = parseMRZ(clean);
    const passengerNames = findPassengerNames(clean);
    const name = mrz.name || passengerNames[0] || findName(clean);
    const flightSegments = extractFlightSegments(clean, fileName);
    const hotels = parseHotelRecords(clean);

    const pnrMatch = upper.match(/(?:BOOKING\s*(?:REFERENCE|REF)|RECORD\s*LOCATOR|PNR)\s*[:#\-]?\s*([A-Z0-9]{5,8})/);
    const eTicketMatch = upper.match(/\b\d{3}-?\d{10}\b/);
    const groupMatch = upper.match(/(?:GROUP\s*NUMBER|رقم\s*المجموعة)\s*[:：#\-]?\s*(\d{6,20})/i);
    const partMatch = upper.match(/\bPART\s*(\d{1,4})\b/i);
    const serviceMatch = upper.match(/(?:NEW\s*GROUP|خدمة)\s*(SS|LS|VH)\b/i);
    const totalPaxMatch = upper.match(/(?:TOTAL\s*PAX|العدد)\s*[:：#\-]?\s*(\d{1,4})/i);
    const hotel = hotels[0] || {};
    const type = classifyDocument(clean, fileName, mrz, hotels, flightSegments);

    const firstArrival = flightSegments.find(function (segment) { return segment.direction === "arrival"; }) || {};
    const firstDeparture = flightSegments.find(function (segment) { return segment.direction === "departure"; }) || {};
    return {
      type: type,
      fields: {
        name: name || "",
        passengerNames: passengerNames.length ? passengerNames : (name ? [name] : []),
        passportNumber: mrz.passportNumber || "",
        nationality: mrz.nationality || "",
        dateOfBirth: mrz.dateOfBirth || "",
        sex: mrz.sex || "",
        passportExpiry: mrz.passportExpiry || "",
        flightNumbers: flightSegments.map(function (segment) { return segment.flightNumber; }).filter(Boolean),
        flightSegments: flightSegments,
        arrivalDate: firstArrival.date || "",
        arrivalFlight: firstArrival.flightNumber || "",
        arrivalTime: firstArrival.time || "",
        arrivalAirport: firstArrival.airport || "",
        departureDate: firstDeparture.date || "",
        departureFlight: firstDeparture.flightNumber || "",
        departureTime: firstDeparture.time || "",
        departureAirport: firstDeparture.airport || "",
        route: flightSegments[0] ? flightSegments[0].route : "",
        pnr: pnrMatch ? pnrMatch[1] : "",
        eTicket: eTicketMatch ? eTicketMatch[0] : "",
        groupNumber: groupMatch ? groupMatch[1] : "",
        partNumber: partMatch ? Number(partMatch[1]) : null,
        serviceCode: serviceMatch ? serviceMatch[1] : "",
        totalPax: totalPaxMatch ? Number(totalPaxMatch[1]) : null,
        hotels: hotels,
        hotelName: hotel.name || "",
        agreementNumber: hotel.agreementNumber || "",
        checkIn: hotel.checkIn || "",
        checkOut: hotel.checkOut || "",
        guestNames: hotel.guestNames || []
      }
    };
  }

  async function scanFiles(files, onProgress) {
    const results = [];
    const list = Array.from(files || []);
    for (let index = 0; index < list.length; index += 1) {
      const file = list[index];
      if (onProgress) onProgress({ current: index + 1, total: list.length, fileName: file.name, stage: "Menyiapkan dokumen", percent: 0 });
      try {
        if (file.size > 25 * 1024 * 1024) throw new Error("File terlalu besar (maksimal 25 MB per file).");
        let text = "";
        const isPDF = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
        if (isPDF) text = await readPDF(file, onProgress);
        else if (/^image\//.test(file.type) || /\.(jpe?g|png|webp)$/i.test(file.name)) text = await ocrImage(file, onProgress);
        else throw new Error("Format belum didukung. Gunakan PDF, JPG, PNG, atau WEBP.");

        const extracted = extractFields(text, file.name);
        results.push({
          fileName: file.name, size: file.size, type: extracted.type,
          fields: extracted.fields, text: text.slice(0, 4000),
          success: !!text.trim(),
          error: text.trim() ? "" : "Teks tidak terbaca. Coba foto/PDF dengan kualitas lebih jelas."
        });
      } catch (error) {
        results.push({ fileName: file.name, size: file.size, type: "other", fields: {}, text: "", success: false, error: error.message || "Gagal membaca dokumen." });
      }
      if (onProgress) onProgress({ current: index + 1, total: list.length, fileName: file.name, stage: "Selesai", percent: 100 });
    }
    if (workerPromise) {
      try { const worker = await workerPromise; await worker.terminate(); } catch (error) { /* cleanup */ }
      workerPromise = null;
    }
    return results;
  }

  window.KH_SCANNER = {
    scanFiles: scanFiles,
    analyzeText: extractFields,
    parseDateTokens: parseDateTokens,
    normalizeName: normalizeName
  };
})();
