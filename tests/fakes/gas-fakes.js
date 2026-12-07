'use strict';

/* Minimal deterministic fakes of Google Apps Script services for unit testing
 * SheetsStore, student/Code.gs.js, and teacher/Code.gs.js in Node.js.
 */

function createGasFakes({ teacherEmail = 'teacher@school.edu.hk', activeEmail = 'teacher@school.edu.hk' } = {}) {
  const props = {};
  const cacheMap = new Map();
  const logs = [];

  function cloneVal(v) {
    return v === undefined ? '' : v;
  }

  function makeRange(sheetObj, startRow, startCol, numRows, numCols) {
    return {
      getRow: () => startRow,
      getColumn: () => startCol,
      getValue: () => {
        const r = sheetObj._rows[startRow - 1];
        return r ? (r[startCol - 1] ?? '') : '';
      },
      setValue: (val) => {
        while (sheetObj._rows.length < startRow) sheetObj._rows.push([]);
        while (sheetObj._rows[startRow - 1].length < startCol) sheetObj._rows[startRow - 1].push('');
        sheetObj._rows[startRow - 1][startCol - 1] = cloneVal(val);
      },
      getValues: () => {
        const out = [];
        for (let r = 0; r < numRows; r++) {
          const rowArr = sheetObj._rows[startRow - 1 + r] || [];
          const rowOut = [];
          for (let c = 0; c < numCols; c++) {
            rowOut.push(rowArr[startCol - 1 + c] ?? '');
          }
          out.push(rowOut);
        }
        return out;
      },
      setValues: (vals) => {
        for (let r = 0; r < vals.length; r++) {
          const rIdx = startRow - 1 + r;
          while (sheetObj._rows.length <= rIdx) sheetObj._rows.push([]);
          for (let c = 0; c < vals[r].length; c++) {
            const cIdx = startCol - 1 + c;
            while (sheetObj._rows[rIdx].length <= cIdx) sheetObj._rows[rIdx].push('');
            sheetObj._rows[rIdx][cIdx] = cloneVal(vals[r][c]);
          }
        }
      },
      setNumberFormat: (fmt) => {
        sheetObj._formats.set(`${startRow}:${startCol}:${numRows}:${numCols}`, fmt);
      },
      clearContent: () => {
        for (let r = 0; r < numRows; r++) {
          const rIdx = startRow - 1 + r;
          const rowArr = sheetObj._rows[rIdx];
          if (!rowArr) continue;
          for (let c = 0; c < numCols; c++) {
            const cIdx = startCol - 1 + c;
            if (cIdx < rowArr.length) rowArr[cIdx] = '';
          }
        }
        while (
          sheetObj._rows.length > 0 &&
          sheetObj._rows[sheetObj._rows.length - 1].every((v) => v === '' || v === null || v === undefined)
        ) {
          sheetObj._rows.pop();
        }
      },
      createTextFinder: (query) => {
        let entireCell = false;
        let matchCaseFlag = false; // Mirrors real GAS TextFinder default (case-insensitive)
        const finder = {
          matchEntireCell: (flag) => {
            entireCell = Boolean(flag);
            return finder;
          },
          matchCase: (flag) => {
            matchCaseFlag = Boolean(flag);
            return finder;
          },
          findAll: () => {
            const hits = [];
            const q = matchCaseFlag ? String(query) : String(query).toLowerCase();
            for (let r = 0; r < numRows; r++) {
              const rowIndex1 = startRow + r;
              const rowArr = sheetObj._rows[rowIndex1 - 1] || [];
              for (let c = 0; c < numCols; c++) {
                const colIndex1 = startCol + c;
                const rawCell = String(rowArr[colIndex1 - 1] ?? '');
                const cellStr = matchCaseFlag ? rawCell : rawCell.toLowerCase();
                const matched = entireCell ? cellStr === q : cellStr.includes(q);
                if (matched) {
                  hits.push(makeRange(sheetObj, rowIndex1, colIndex1, 1, 1));
                }
              }
            }
            return hits;
          },
          findNext: () => {
            const all = finder.findAll();
            return all.length ? all[0] : null;
          }
        };
        return finder;
      }
    };
  }

  function makeSheet(name) {
    const sheetObj = {
      _name: name,
      _rows: [],
      _maxRows: 1000,
      _formats: new Map(),
      getName: () => name,
      getLastRow: () => sheetObj._rows.length,
      getMaxRows: () => Math.max(sheetObj._maxRows, sheetObj._rows.length),
      deleteRows: (startRow, howMany) => {
        const sIdx = Math.max(0, startRow - 1);
        if (sIdx < sheetObj._rows.length) {
          sheetObj._rows.splice(sIdx, howMany);
        }
        sheetObj._maxRows = Math.max(1, sheetObj.getMaxRows() - howMany);
      },
      appendRow: (arr) => {
        sheetObj._rows.push((arr || []).map(cloneVal));
      },
      getRange: (a1OrRow, col, numRows, numCols) => {
        if (typeof a1OrRow === 'string') {
          const parts = a1OrRow.split(':');
          const cStart = parts[0].charCodeAt(0) - 64;
          const cEnd = (parts[1] ? parts[1].charCodeAt(0) - 64 : cStart);
          return makeRange(sheetObj, 1, cStart, Math.max(1, sheetObj._rows.length), Math.max(1, cEnd - cStart + 1));
        }
        return makeRange(sheetObj, a1OrRow, col, numRows || 1, numCols || 1);
      }
    };
    return sheetObj;
  }

  function createFakeSpreadsheet(id, name) {
    const localSheets = new Map();
    return {
      _id: id,
      _name: name || id,
      _sheets: localSheets,
      getId: () => id,
      getUrl: () => `https://docs.google.com/spreadsheets/d/${id}/edit`,
      getSheetByName: (n) => localSheets.get(n) || null,
      insertSheet: (n) => {
        const s = makeSheet(n);
        localSheets.set(n, s);
        return s;
      }
    };
  }

  const fakeSpreadsheet = createFakeSpreadsheet('primary-ss', 'Primary');
  const sheets = fakeSpreadsheet._sheets;
  const spreadsheetsById = new Map();
  let createdSsSeq = 0;

  let uuidSeq = 0;
  let currentActiveEmail = activeEmail;

  const globals = {
    SpreadsheetApp: {
      openById: (id) => spreadsheetsById.get(id) || fakeSpreadsheet,
      getActiveSpreadsheet: () => fakeSpreadsheet,
      create: (name) => {
        createdSsSeq += 1;
        const newId = `created-ss-${createdSsSeq}`;
        const ssNew = createFakeSpreadsheet(newId, name);
        spreadsheetsById.set(newId, ssNew);
        return ssNew;
      }
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (Object.prototype.hasOwnProperty.call(props, k) ? props[k] : null),
        setProperty: (k, v) => { props[k] = String(v); }
      })
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => (cacheMap.has(k) ? cacheMap.get(k) : null),
        put: (k, v) => { cacheMap.set(k, String(v)); },
        remove: (k) => { cacheMap.delete(k); }
      })
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => true,
        releaseLock: () => {}
      })
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (txt) => {
        const out = {
          _text: txt,
          _mime: '',
          setMimeType: (m) => { out._mime = m; return out; },
          getContent: () => out._text
        };
        return out;
      }
    },
    HtmlService: {
      createHtmlOutput: (html) => ({
        _html: html,
        _title: '',
        setTitle(t) { this._title = t; return this; },
        getContent() { return this._html; }
      }),
      createHtmlOutputFromFile: (name) => ({
        _file: name,
        _title: '',
        setTitle(t) { this._title = t; return this; },
        getContent() { return `FILE:${name}`; }
      })
    },
    Session: {
      getActiveUser: () => ({ getEmail: () => currentActiveEmail }),
      getEffectiveUser: () => ({ getEmail: () => teacherEmail })
    },
    Utilities: {
      getUuid: () => {
        uuidSeq += 1;
        const h = ((uuidSeq * 2654435761) >>> 0).toString(16).padStart(8, '0');
        const h2 = uuidSeq.toString(16).padStart(12, '0');
        return `${h}-0000-4000-8000-${h2}`;
      }
    },
    Logger: {
      log: (msg) => { logs.push(String(msg)); }
    }
  };

  return {
    globals,
    props,
    sheets,
    spreadsheetsById,
    logs,
    spreadsheet: fakeSpreadsheet,
    setActiveEmail: (email) => { currentActiveEmail = email; },
    clearCache: () => cacheMap.clear()
  };
}

module.exports = { createGasFakes };
