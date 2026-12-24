/* Classroom Live Tracker V0.1 — Google Sheets Store Adapter
 * Runs in Google Apps Script V8 and in Node.js (tested with gas-fakes).
 */
var CLTSheetsStore = (function () {
  'use strict';

  var SHEETS = {
    SESSIONS: 'Sessions',
    PARTICIPANTS: 'Participants',
    ANSWERS: 'Answers',
    CLASSROOM_STATE: 'ClassroomState',
    CONTROL_LOGS: 'ControlLogs'
  };

  var HEADERS = {
    Sessions: ['session_id', 'join_code', 'class_name', 'activity_id', 'activity_version', 'created_at', 'ended_at', 'status'],
    Participants: ['participant_id', 'session_id', 'student_identifier', 'token_hash', 'joined_at', 'last_seen_at', 'last_acknowledged_state_version'],
    Answers: ['event_id', 'session_id', 'participant_id', 'section_id', 'question_id', 'answer', 'correct', 'attempt', 'duration_ms', 'client_timestamp', 'server_timestamp', 'observed_state_version'],
    ClassroomState: ['session_id', 'global_paused', 'section_states_json', 'announcement', 'state_version', 'updated_at'],
    ControlLogs: ['event_id', 'session_id', 'action', 'target_section', 'previous_state', 'new_state', 'state_version', 'timestamp']
  };

  function setupSheets(ss) {
    var names = Object.keys(HEADERS);
    var summary = [];
    for (var i = 0; i < names.length; i++) {
      var name = names[i];
      var expected = HEADERS[name];
      var sheet = ss.getSheetByName(name);
      if (!sheet) {
        sheet = ss.insertSheet(name);
        sheet.getRange(1, 1, 1, expected.length).setValues([expected]);
        summary.push({ sheet: name, action: 'CREATED' });
      } else {
        var lastRow = sheet.getLastRow();
        if (lastRow === 0) {
          sheet.getRange(1, 1, 1, expected.length).setValues([expected]);
          summary.push({ sheet: name, action: 'HEADERS_INITIALIZED' });
        } else {
          var current = sheet.getRange(1, 1, 1, expected.length).getValues()[0];
          var allEmpty = current.every(function (v) { return v === '' || v === null || v === undefined; });
          if (allEmpty) {
            sheet.getRange(1, 1, 1, expected.length).setValues([expected]);
            summary.push({ sheet: name, action: 'HEADERS_INITIALIZED' });
          } else {
            var mismatch = false;
            for (var c = 0; c < expected.length; c++) {
              if (String(current[c]) !== expected[c]) {
                mismatch = true;
                break;
              }
            }
            if (mismatch) {
              if (typeof Logger !== 'undefined' && Logger.log) {
                Logger.log('WARNING: Header mismatch on sheet ' + name + '. Existing data untouched.');
              }
              summary.push({ sheet: name, action: 'WARNING_MISMATCH' });
            } else {
              summary.push({ sheet: name, action: 'OK' });
            }
          }
        }
      }
      if (name === SHEETS.ANSWERS) {
        sheet.getRange('A:F').setNumberFormat('@');
        sheet.getRange('J:K').setNumberFormat('@');
      } else if (name === SHEETS.SESSIONS) {
        sheet.getRange('A:H').setNumberFormat('@');
      } else if (name === SHEETS.PARTICIPANTS) {
        sheet.getRange('A:F').setNumberFormat('@');
      } else if (name === SHEETS.CLASSROOM_STATE) {
        sheet.getRange('A:A').setNumberFormat('@');
        sheet.getRange('C:D').setNumberFormat('@');
        sheet.getRange('F:F').setNumberFormat('@');
      } else if (name === SHEETS.CONTROL_LOGS) {
        sheet.getRange('A:F').setNumberFormat('@');
        sheet.getRange('H:H').setNumberFormat('@');
      }
    }
    return summary;
  }

  function rowToObj(headers, row) {
    var obj = {};
    for (var i = 0; i < headers.length; i++) {
      obj[headers[i]] = row[i];
    }
    return obj;
  }

  function objToRow(headers, obj) {
    var arr = [];
    for (var i = 0; i < headers.length; i++) {
      var val = obj[headers[i]];
      arr.push(val === undefined || val === null ? '' : val);
    }
    return arr;
  }

  function create(options) {
    var opts = options || {};
    var ss = opts.spreadsheet || null;
    var cache = opts.cache || null;
    var teacherSingleWriter = Boolean(opts.teacherSingleWriter);
    var sheetHandles = Object.create(null);
    var rowMem = Object.create(null);

    function getSs() {
      if (!ss) {
        ss = SpreadsheetApp.openById(opts.spreadsheetId);
      }
      return ss;
    }

    function getSheet(name) {
      if (sheetHandles[name]) return sheetHandles[name];
      var s = getSs().getSheetByName(name);
      if (!s) {
        throw new Error('找不到工作表：' + name + '（請先執行 setupSheets）');
      }
      sheetHandles[name] = s;
      return s;
    }

    function getArchEpoch() {
      if (!cache) return '0';
      try {
        return cache.get('clt:archEpoch') || '0';
      } catch (e) {
        return '0';
      }
    }

    function bumpArchEpoch() {
      rowMem = Object.create(null);
      if (cache) {
        try {
          var prev = parseInt(cache.get('clt:archEpoch') || '0', 10) || 0;
          var next = Math.max(Date.now(), prev + 1);
          cache.put('clt:archEpoch', String(next), 21600);
        } catch (e) {
          // ignore cache failures
        }
      }
    }

    function rowKey(kind, id) {
      return 'row:' + getArchEpoch() + ':' + kind + ':' + id;
    }

    function getCachedRowNum(cacheKey) {
      if (!cacheKey) return -1;
      if (rowMem[cacheKey] >= 2) return rowMem[cacheKey];
      if (cache) {
        var cachedRow = cache.get(cacheKey);
        if (cachedRow) {
          var rNum = parseInt(cachedRow, 10);
          if (rNum >= 2) return rNum;
        }
      }
      return -1;
    }

    function saveCachedRowNum(cacheKey, rowIdx) {
      if (!cacheKey || rowIdx < 2) return;
      rowMem[cacheKey] = rowIdx;
      if (cache) {
        try {
          cache.put(cacheKey, String(rowIdx), 21600);
        } catch (e) {
          // ignore cache failures
        }
      }
    }

    function findRowIndexByCol(sheet, colIndex, matchValue, cacheKey) {
      var target = String(matchValue);
      var rNum = getCachedRowNum(cacheKey);
      if (rNum >= 2) {
        try {
          var val = String(sheet.getRange(rNum, colIndex).getValue());
          if (val === target) {
            rowMem[cacheKey] = rNum;
            return rNum;
          }
        } catch (eRange) {
          // row out of range -> fallback to TextFinder
        }
      }
      var lastRow = sheet.getLastRow();
      if (lastRow < 2) return -1;
      var range = sheet.getRange(2, colIndex, lastRow - 1, 1);
      var hit = range.createTextFinder(target).matchEntireCell(true).matchCase(true).findNext();
      if (!hit) return -1;
      var rowIdx = hit.getRow();
      saveCachedRowNum(cacheKey, rowIdx);
      return rowIdx;
    }

    function readRowByCachedIndex(sheet, colIndex, matchValue, numCols, cacheKey) {
      var target = String(matchValue);
      var rNum = getCachedRowNum(cacheKey);
      if (rNum >= 2) {
        try {
          var vals = sheet.getRange(rNum, 1, 1, numCols).getValues()[0];
          if (String(vals[colIndex - 1]) === target) {
            rowMem[cacheKey] = rNum;
            return { rowIdx: rNum, values: vals };
          }
        } catch (eRange) {
          // fallback to TextFinder
        }
      }
      var lastRow = sheet.getLastRow();
      if (lastRow < 2) return null;
      var range = sheet.getRange(2, colIndex, lastRow - 1, 1);
      var hit = range.createTextFinder(target).matchEntireCell(true).matchCase(true).findNext();
      if (!hit) return null;
      var rowIdx = hit.getRow();
      saveCachedRowNum(cacheKey, rowIdx);
      return {
        rowIdx: rowIdx,
        values: sheet.getRange(rowIdx, 1, 1, numCols).getValues()[0]
      };
    }

    function findAllMatchingRows(sheet, colIndex, matchValue) {
      var lastRow = sheet.getLastRow();
      if (lastRow < 2) return [];
      var range = sheet.getRange(2, colIndex, lastRow - 1, 1);
      var hits = range.createTextFinder(String(matchValue)).matchEntireCell(true).matchCase(true).findAll();
      var rows = [];
      for (var i = 0; i < hits.length; i++) {
        rows.push(hits[i].getRow());
      }
      return rows;
    }

    function normalizeSessionRow(row) {
      var obj = rowToObj(HEADERS.Sessions, row);
      obj.session_id = String(obj.session_id);
      obj.join_code = String(obj.join_code);
      obj.class_name = String(obj.class_name);
      obj.activity_id = String(obj.activity_id);
      obj.status = String(obj.status);
      return obj;
    }

    function normalizeStateRow(row) {
      var obj = rowToObj(HEADERS.ClassroomState, row);
      obj.session_id = String(obj.session_id);
      obj.global_paused = obj.global_paused === true || obj.global_paused === 'TRUE' || obj.global_paused === 'true';
      obj.state_version = Number(obj.state_version) || 1;
      return obj;
    }

    function normalizeParticipantRow(row) {
      var obj = rowToObj(HEADERS.Participants, row);
      obj.participant_id = String(obj.participant_id);
      obj.session_id = String(obj.session_id);
      obj.student_identifier = String(obj.student_identifier);
      obj.token_hash = String(obj.token_hash);
      obj.last_acknowledged_state_version = Number(obj.last_acknowledged_state_version) || 0;
      return obj;
    }

    function normalizeAnswerRow(row) {
      var obj = rowToObj(HEADERS.Answers, row);
      obj.event_id = String(obj.event_id);
      obj.session_id = String(obj.session_id);
      obj.participant_id = String(obj.participant_id);
      obj.section_id = String(obj.section_id);
      obj.question_id = String(obj.question_id);
      obj.answer = String(obj.answer);
      obj.correct = obj.correct === true || obj.correct === 'TRUE' || obj.correct === 'true';
      obj.attempt = Number(obj.attempt) || 1;
      obj.duration_ms = Number(obj.duration_ms) || 0;
      obj.observed_state_version = Number(obj.observed_state_version) || 0;
      return obj;
    }

    return {
      getSessionByJoinCode: function (joinCode) {
        var sheet = getSheet(SHEETS.SESSIONS);
        var rowIndices = findAllMatchingRows(sheet, 2, String(joinCode));
        if (!rowIndices.length) return null;
        var lastObj = null;
        for (var i = 0; i < rowIndices.length; i++) {
          var vals = sheet.getRange(rowIndices[i], 1, 1, HEADERS.Sessions.length).getValues()[0];
          var obj = normalizeSessionRow(vals);
          lastObj = obj;
          if (obj.status === 'ACTIVE') {
            return obj;
          }
        }
        return lastObj;
      },

      getSession: function (sessionId) {
        if (teacherSingleWriter && cache) {
          var cSess = cache.get('t:sess:' + sessionId);
          if (cSess) {
            try { return JSON.parse(cSess); } catch (e) {}
          }
        }
        var sheet = getSheet(SHEETS.SESSIONS);
        var found = readRowByCachedIndex(sheet, 1, sessionId, HEADERS.Sessions.length, rowKey('sess', sessionId));
        if (!found) return null;
        var obj = normalizeSessionRow(found.values);
        if (teacherSingleWriter && cache) {
          cache.put('t:sess:' + sessionId, JSON.stringify(obj), 300);
        }
        return obj;
      },

      insertSession: function (row) {
        var sheet = getSheet(SHEETS.SESSIONS);
        var nextRow = Math.max(2, sheet.getLastRow() + 1);
        sheet.getRange(nextRow, 1, 1, HEADERS.Sessions.length).setValues([objToRow(HEADERS.Sessions, row)]);
        saveCachedRowNum(rowKey('sess', row.session_id), nextRow);
        if (cache) {
          try {
            var ansLastRow = getSheet(SHEETS.ANSWERS).getLastRow();
            cache.put('ansStart:' + getArchEpoch() + ':' + row.session_id, String(Math.max(2, ansLastRow + 1)), 21600);
          } catch (eAns) {
            // ignore if Answers sheet unavailable
          }
        }
        if (teacherSingleWriter && cache) {
          cache.put('t:sess:' + row.session_id, JSON.stringify(row), 300);
        }
      },

      updateSession: function (sessionId, patch) {
        var sheet = getSheet(SHEETS.SESSIONS);
        var found = readRowByCachedIndex(sheet, 1, sessionId, HEADERS.Sessions.length, rowKey('sess', sessionId));
        if (!found) return null;
        var obj = normalizeSessionRow(found.values);
        var keys = Object.keys(patch);
        for (var i = 0; i < keys.length; i++) {
          obj[keys[i]] = patch[keys[i]];
        }
        sheet.getRange(found.rowIdx, 1, 1, HEADERS.Sessions.length).setValues([objToRow(HEADERS.Sessions, obj)]);
        if (teacherSingleWriter && cache) {
          cache.put('t:sess:' + sessionId, JSON.stringify(obj), 300);
        }
        return obj;
      },

      getStateRow: function (sessionId) {
        if (teacherSingleWriter && cache) {
          var cState = cache.get('t:state:' + sessionId);
          if (cState) {
            try { return JSON.parse(cState); } catch (e) {}
          }
        }
        var sheet = getSheet(SHEETS.CLASSROOM_STATE);
        var found = readRowByCachedIndex(sheet, 1, sessionId, HEADERS.ClassroomState.length, rowKey('state', sessionId));
        if (!found) return null;
        var obj = normalizeStateRow(found.values);
        if (teacherSingleWriter && cache) {
          cache.put('t:state:' + sessionId, JSON.stringify(obj), 300);
        }
        return obj;
      },

      putStateRow: function (row) {
        var sheet = getSheet(SHEETS.CLASSROOM_STATE);
        var vals = [objToRow(HEADERS.ClassroomState, row)];
        var rKey = rowKey('state', row.session_id);
        var r = teacherSingleWriter ? getCachedRowNum(rKey) : -1;
        if (r < 2) {
          r = findRowIndexByCol(sheet, 1, row.session_id, rKey);
        }
        if (r >= 2) {
          sheet.getRange(r, 1, 1, HEADERS.ClassroomState.length).setValues(vals);
        } else {
          var nextRow = Math.max(2, sheet.getLastRow() + 1);
          sheet.getRange(nextRow, 1, 1, HEADERS.ClassroomState.length).setValues(vals);
          saveCachedRowNum(rKey, nextRow);
        }
        if (teacherSingleWriter && cache) {
          var normalized = normalizeStateRow(vals[0]);
          cache.put('t:state:' + row.session_id, JSON.stringify(normalized), 300);
        }
      },

      findParticipantByTokenHash: function (tokenHash) {
        if (!tokenHash || tokenHash === 'RELEASED' || tokenHash === 'RESET') return null;
        var sheet = getSheet(SHEETS.PARTICIPANTS);
        var r = findRowIndexByCol(sheet, 4, tokenHash, null);
        if (r < 2) return null;
        return normalizeParticipantRow(sheet.getRange(r, 1, 1, HEADERS.Participants.length).getValues()[0]);
      },

      findParticipant: function (sessionId, identifier) {
        var sheet = getSheet(SHEETS.PARTICIPANTS);
        var lastRow = sheet.getLastRow();
        if (lastRow < 2) return null;
        var vals = sheet.getRange(2, 1, lastRow - 1, HEADERS.Participants.length).getValues();
        for (var i = 0; i < vals.length; i++) {
          if (String(vals[i][1]) === sessionId && String(vals[i][2]) === identifier && String(vals[i][3]) !== 'RESET') {
            var obj = normalizeParticipantRow(vals[i]);
            if (cache) cache.put(rowKey('part', obj.participant_id), String(i + 2), 21600);
            return obj;
          }
        }
        return null;
      },

      getParticipantById: function (sessionId, participantId) {
        var sheet = getSheet(SHEETS.PARTICIPANTS);
        var found = readRowByCachedIndex(sheet, 1, participantId, HEADERS.Participants.length, rowKey('part', participantId));
        if (!found) return null;
        var obj = normalizeParticipantRow(found.values);
        if (obj.session_id !== sessionId) return null;
        return obj;
      },

      insertParticipant: function (row) {
        var sheet = getSheet(SHEETS.PARTICIPANTS);
        var nextRow = Math.max(2, sheet.getLastRow() + 1);
        sheet.getRange(nextRow, 1, 1, HEADERS.Participants.length).setValues([objToRow(HEADERS.Participants, row)]);
        if (cache) {
          cache.put(rowKey('part', row.participant_id), String(nextRow), 21600);
        }
      },

      updateParticipantSeen: function (sessionId, participantId, lastSeenAt, ackVersion) {
        var sheet = getSheet(SHEETS.PARTICIPANTS);
        var r = findRowIndexByCol(sheet, 1, participantId, rowKey('part', participantId));
        if (r < 2) return;
        var rowVals = sheet.getRange(r, 1, 1, HEADERS.Participants.length).getValues()[0];
        if (String(rowVals[1]) !== sessionId) return;
        var prevAck = Number(rowVals[6]) || 0;
        var nextAck = typeof ackVersion === 'number' && ackVersion > prevAck ? ackVersion : prevAck;
        sheet.getRange(r, 6, 1, 2).setValues([[lastSeenAt, nextAck]]);
      },

      setParticipantTokenHash: function (sessionId, participantId, newHash) {
        var sheet = getSheet(SHEETS.PARTICIPANTS);
        var r = findRowIndexByCol(sheet, 1, participantId, rowKey('part', participantId));
        if (r < 2) return false;
        var rowVals = sheet.getRange(r, 1, 1, HEADERS.Participants.length).getValues()[0];
        if (String(rowVals[1]) !== sessionId) return false;
        sheet.getRange(r, 4).setValue(newHash);
        return true;
      },

      hasEvent: function (eventId) {
        var sheet = getSheet(SHEETS.ANSWERS);
        var lastRow = sheet.getLastRow();
        if (lastRow < 2) return false;
        var hit = sheet.getRange(2, 1, lastRow - 1, 1).createTextFinder(String(eventId)).matchEntireCell(true).matchCase(true).findNext();
        return hit !== null;
      },

      appendAnswers: function (rows) {
        if (!rows || !rows.length) return;
        var sheet = getSheet(SHEETS.ANSWERS);
        var startRow = Math.max(2, sheet.getLastRow() + 1);
        var values = [];
        for (var i = 0; i < rows.length; i++) {
          values.push(objToRow(HEADERS.Answers, rows[i]));
        }
        sheet.getRange(startRow, 1, values.length, HEADERS.Answers.length).setValues(values);
      },

      appendControlLog: function (row) {
        var sheet = getSheet(SHEETS.CONTROL_LOGS);
        sheet.appendRow(objToRow(HEADERS.ControlLogs, row));
      },

      listControlLogs: function (sessionId) {
        var sheet = getSheet(SHEETS.CONTROL_LOGS);
        var lastRow = sheet.getLastRow();
        if (lastRow < 2) return [];
        var vals = sheet.getRange(2, 1, lastRow - 1, HEADERS.ControlLogs.length).getValues();
        var out = [];
        for (var i = 0; i < vals.length; i++) {
          if (String(vals[i][1]) === sessionId) {
            var obj = rowToObj(HEADERS.ControlLogs, vals[i]);
            obj.event_id = String(obj.event_id);
            obj.session_id = String(obj.session_id);
            obj.action = String(obj.action);
            obj.target_section = String(obj.target_section);
            obj.previous_state = String(obj.previous_state);
            obj.new_state = String(obj.new_state);
            obj.state_version = Number(obj.state_version) || 0;
            obj.timestamp = String(obj.timestamp);
            out.push(obj);
          }
        }
        return out;
      },

      listParticipants: function (sessionId) {
        var sheet = getSheet(SHEETS.PARTICIPANTS);
        var lastRow = sheet.getLastRow();
        if (lastRow < 2) return [];
        var vals = sheet.getRange(2, 1, lastRow - 1, HEADERS.Participants.length).getValues();
        var out = [];
        for (var i = 0; i < vals.length; i++) {
          if (String(vals[i][1]) === sessionId && String(vals[i][3]) !== 'RESET') {
            out.push(normalizeParticipantRow(vals[i]));
          }
        }
        return out;
      },

      listAnswers: function (sessionId, cursor, participantId) {
        var sheet = getSheet(SHEETS.ANSWERS);
        var lastRow = sheet.getLastRow();
        if (lastRow < 2) {
          return { rows: [], cursor: 0 };
        }
        var c = typeof cursor === 'number' && cursor > 0 ? cursor : 0;
        var startRow = c + 2;
        var totalDataRows = lastRow - 1;
        var epoch = getArchEpoch();
        var ansStartKey = 'ansStart:' + epoch + ':' + sessionId;
        var cachedStart = -1;
        if (c === 0 && !participantId && cache) {
          var rawStart = cache.get(ansStartKey);
          if (rawStart) {
            var parsedStart = parseInt(rawStart, 10);
            if (parsedStart >= 2 && parsedStart <= lastRow + 1) {
              cachedStart = parsedStart;
              startRow = parsedStart;
            }
          }
        }
        if (startRow > lastRow) {
          return { rows: [], cursor: totalDataRows };
        }
        var count = lastRow - startRow + 1;
        var vals = sheet.getRange(startRow, 1, count, HEADERS.Answers.length).getValues();
        var out = [];
        var firstMatchedRow = -1;
        for (var i = 0; i < vals.length; i++) {
          var obj = normalizeAnswerRow(vals[i]);
          if (obj.session_id === sessionId) {
            if (firstMatchedRow < 0) firstMatchedRow = startRow + i;
            if (!participantId || obj.participant_id === participantId) {
              out.push(obj);
            }
          }
        }
        if (c === 0 && !participantId && cache && cachedStart < 2) {
          try {
            cache.put(ansStartKey, String(firstMatchedRow >= 2 ? firstMatchedRow : (lastRow + 1)), 21600);
          } catch (eAnsCache) {
            // ignore
          }
        }
        return {
          rows: out,
          cursor: totalDataRows
        };
      },

      listSessions: function () {
        var sheet = getSheet(SHEETS.SESSIONS);
        var lastRow = sheet.getLastRow();
        if (lastRow < 2) return [];
        var vals = sheet.getRange(2, 1, lastRow - 1, HEADERS.Sessions.length).getValues();
        var out = [];
        for (var i = 0; i < vals.length; i++) {
          out.push(normalizeSessionRow(vals[i]));
        }
        out.sort(function (a, b) {
          return String(b.created_at).localeCompare(String(a.created_at));
        });
        return out;
      },

      getStorageStats: function () {
        var sessSheet = getSheet(SHEETS.SESSIONS);
        var sessLast = sessSheet.getLastRow();
        var activeSessions = 0;
        var endedSessions = 0;
        if (sessLast >= 2) {
          var statusCol = sessSheet.getRange(2, 8, sessLast - 1, 1).getValues();
          for (var i = 0; i < statusCol.length; i++) {
            if (String(statusCol[i][0]) === 'ENDED') endedSessions += 1;
            else activeSessions += 1;
          }
        }
        var archInfo = typeof opts.getArchiveInfo === 'function'
          ? opts.getArchiveInfo()
          : { configured: false, url: '' };
        return {
          sessions: Math.max(0, sessLast - 1),
          activeSessions: activeSessions,
          endedSessions: endedSessions,
          participants: Math.max(0, getSheet(SHEETS.PARTICIPANTS).getLastRow() - 1),
          answers: Math.max(0, getSheet(SHEETS.ANSWERS).getLastRow() - 1),
          controlLogs: Math.max(0, getSheet(SHEETS.CONTROL_LOGS).getLastRow() - 1),
          archiveConfigured: Boolean(archInfo && archInfo.configured),
          archiveSpreadsheetUrl: (archInfo && archInfo.url) || ''
        };
      },

      archiveEndedSessions: function (sessionIds) {
        if (typeof opts.getOrCreateArchiveSpreadsheet !== 'function') {
          throw new Error('未設定封存試算表');
        }
        var archiveSs = opts.getOrCreateArchiveSpreadsheet();
        setupSheets(archiveSs);

        var idSet = Object.create(null);
        for (var i = 0; i < (sessionIds || []).length; i++) {
          idSet[String(sessionIds[i])] = true;
        }

        var specs = [
          { name: SHEETS.SESSIONS, headers: HEADERS.Sessions, sidColIdx: 0, key: 'archivedSessions' },
          { name: SHEETS.PARTICIPANTS, headers: HEADERS.Participants, sidColIdx: 1, key: 'archivedParticipants' },
          { name: SHEETS.ANSWERS, headers: HEADERS.Answers, sidColIdx: 1, key: 'archivedAnswers' },
          { name: SHEETS.CLASSROOM_STATE, headers: HEADERS.ClassroomState, sidColIdx: 0, key: 'archivedClassroomStates' },
          { name: SHEETS.CONTROL_LOGS, headers: HEADERS.ControlLogs, sidColIdx: 1, key: 'archivedControlLogs' }
        ];

        var plans = [];
        var counts = {
          archivedSessions: 0,
          archivedParticipants: 0,
          archivedAnswers: 0,
          archivedClassroomStates: 0,
          archivedControlLogs: 0
        };
        var touchedSessionIds = Object.create(null);
        var keptSessionsCount = 0;

        // Phase 1: Read, partition, and append all matching rows to the archive spreadsheet first
        for (var s = 0; s < specs.length; s++) {
          var spec = specs[s];
          var liveSheet = getSheet(spec.name);
          var oldLastRow = liveSheet.getLastRow();
          var numCols = spec.headers.length;
          var toArchive = [];
          var toKeep = [];
          if (oldLastRow >= 2) {
            var vals = liveSheet.getRange(2, 1, oldLastRow - 1, numCols).getValues();
            for (var r = 0; r < vals.length; r++) {
              var row = vals[r];
              var sid = String(row[spec.sidColIdx]);
              if (spec.sidColIdx === 0 && sid) {
                touchedSessionIds[sid] = true;
              }
              if (idSet[sid]) {
                toArchive.push(row);
              } else {
                toKeep.push(row);
              }
            }
          }
          if (spec.name === SHEETS.SESSIONS) {
            keptSessionsCount = toKeep.length;
          }
          if (toArchive.length > 0) {
            var archSheet = archiveSs.getSheetByName(spec.name);
            var archStart = Math.max(2, archSheet.getLastRow() + 1);
            archSheet.getRange(archStart, 1, toArchive.length, numCols).setValues(toArchive);
          }
          counts[spec.key] = toArchive.length;
          plans.push({
            spec: spec,
            liveSheet: liveSheet,
            oldLastRow: oldLastRow,
            numCols: numCols,
            toArchive: toArchive,
            toKeep: toKeep
          });
        }

        // Phase 2: Prune live sheets only after all 5 archive writes succeeded
        for (var p = 0; p < plans.length; p++) {
          var plan = plans[p];
          if (plan.toArchive.length === 0) continue;
          var sh = plan.liveSheet;
          if (plan.toKeep.length > 0) {
            sh.getRange(2, 1, plan.toKeep.length, plan.numCols).setValues(plan.toKeep);
          }
          var clearStart = 2 + plan.toKeep.length;
          if (plan.oldLastRow >= clearStart) {
            sh.getRange(clearStart, 1, plan.oldLastRow - clearStart + 1, plan.numCols).clearContent();
          }
          if (typeof sh.getMaxRows === 'function' && typeof sh.deleteRows === 'function') {
            var targetMax = Math.max(100, 1 + plan.toKeep.length + 50);
            var curMax = sh.getMaxRows();
            if (curMax > targetMax + 50) {
              sh.deleteRows(targetMax + 1, curMax - targetMax);
            }
          }
        }

        // Phase 3: Bump cache epoch and clear session/state caches
        bumpArchEpoch();
        if (cache) {
          var allTouched = Object.keys(touchedSessionIds);
          for (var t = 0; t < allTouched.length; t++) {
            try {
              cache.remove('t:sess:' + allTouched[t]);
              cache.remove('t:state:' + allTouched[t]);
            } catch (eRem) {
              // ignore
            }
          }
        }

        return {
          archivedSessions: counts.archivedSessions,
          archivedParticipants: counts.archivedParticipants,
          archivedAnswers: counts.archivedAnswers,
          archivedClassroomStates: counts.archivedClassroomStates,
          archivedControlLogs: counts.archivedControlLogs,
          remainingSessions: keptSessionsCount,
          archiveSpreadsheetId: typeof archiveSs.getId === 'function' ? archiveSs.getId() : '',
          archiveSpreadsheetUrl: typeof archiveSs.getUrl === 'function' ? archiveSs.getUrl() : ''
        };
      }
    };
  }

  return {
    SHEETS: SHEETS,
    HEADERS: HEADERS,
    setupSheets: setupSheets,
    create: create
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = CLTSheetsStore;
}
