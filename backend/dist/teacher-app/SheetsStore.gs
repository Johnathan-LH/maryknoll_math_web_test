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
    var ss = opts.spreadsheet || SpreadsheetApp.openById(opts.spreadsheetId);
    var cache = opts.cache || null;

    function getSheet(name) {
      var s = ss.getSheetByName(name);
      if (!s) {
        throw new Error('找不到工作表：' + name + '（請先執行 setupSheets）');
      }
      return s;
    }

    function findRowIndexByCol(sheet, colIndex, matchValue, cacheKey) {
      var target = String(matchValue);
      if (cache && cacheKey) {
        var cachedRow = cache.get(cacheKey);
        if (cachedRow) {
          var rNum = parseInt(cachedRow, 10);
          if (rNum >= 2 && rNum <= sheet.getLastRow()) {
            var val = String(sheet.getRange(rNum, colIndex).getValue());
            if (val === target) {
              return rNum;
            }
          }
        }
      }
      var lastRow = sheet.getLastRow();
      if (lastRow < 2) return -1;
      var range = sheet.getRange(2, colIndex, lastRow - 1, 1);
      var hit = range.createTextFinder(target).matchEntireCell(true).matchCase(true).findNext();
      if (!hit) return -1;
      var rowIdx = hit.getRow();
      if (cache && cacheKey) {
        try {
          cache.put(cacheKey, String(rowIdx), 21600);
        } catch (e) {
          // ignore cache failures
        }
      }
      return rowIdx;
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
        var sheet = getSheet(SHEETS.SESSIONS);
        var r = findRowIndexByCol(sheet, 1, sessionId, 'row:sess:' + sessionId);
        if (r < 2) return null;
        return normalizeSessionRow(sheet.getRange(r, 1, 1, HEADERS.Sessions.length).getValues()[0]);
      },

      insertSession: function (row) {
        var sheet = getSheet(SHEETS.SESSIONS);
        var nextRow = Math.max(2, sheet.getLastRow() + 1);
        sheet.getRange(nextRow, 1, 1, HEADERS.Sessions.length).setValues([objToRow(HEADERS.Sessions, row)]);
        if (cache) {
          cache.put('row:sess:' + row.session_id, String(nextRow), 21600);
        }
      },

      updateSession: function (sessionId, patch) {
        var sheet = getSheet(SHEETS.SESSIONS);
        var r = findRowIndexByCol(sheet, 1, sessionId, 'row:sess:' + sessionId);
        if (r < 2) return null;
        var range = sheet.getRange(r, 1, 1, HEADERS.Sessions.length);
        var obj = normalizeSessionRow(range.getValues()[0]);
        var keys = Object.keys(patch);
        for (var i = 0; i < keys.length; i++) {
          obj[keys[i]] = patch[keys[i]];
        }
        range.setValues([objToRow(HEADERS.Sessions, obj)]);
        return obj;
      },

      getStateRow: function (sessionId) {
        var sheet = getSheet(SHEETS.CLASSROOM_STATE);
        var r = findRowIndexByCol(sheet, 1, sessionId, 'row:state:' + sessionId);
        if (r < 2) return null;
        return normalizeStateRow(sheet.getRange(r, 1, 1, HEADERS.ClassroomState.length).getValues()[0]);
      },

      putStateRow: function (row) {
        var sheet = getSheet(SHEETS.CLASSROOM_STATE);
        var r = findRowIndexByCol(sheet, 1, row.session_id, 'row:state:' + row.session_id);
        var vals = [objToRow(HEADERS.ClassroomState, row)];
        if (r >= 2) {
          sheet.getRange(r, 1, 1, HEADERS.ClassroomState.length).setValues(vals);
        } else {
          var nextRow = Math.max(2, sheet.getLastRow() + 1);
          sheet.getRange(nextRow, 1, 1, HEADERS.ClassroomState.length).setValues(vals);
          if (cache) {
            cache.put('row:state:' + row.session_id, String(nextRow), 21600);
          }
        }
      },

      findParticipantByTokenHash: function (tokenHash) {
        if (!tokenHash || tokenHash === 'RELEASED') return null;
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
          if (String(vals[i][1]) === sessionId && String(vals[i][2]) === identifier) {
            var obj = normalizeParticipantRow(vals[i]);
            if (cache) cache.put('row:part:' + obj.participant_id, String(i + 2), 21600);
            return obj;
          }
        }
        return null;
      },

      insertParticipant: function (row) {
        var sheet = getSheet(SHEETS.PARTICIPANTS);
        var nextRow = Math.max(2, sheet.getLastRow() + 1);
        sheet.getRange(nextRow, 1, 1, HEADERS.Participants.length).setValues([objToRow(HEADERS.Participants, row)]);
        if (cache) {
          cache.put('row:part:' + row.participant_id, String(nextRow), 21600);
        }
      },

      updateParticipantSeen: function (sessionId, participantId, lastSeenAt, ackVersion) {
        var sheet = getSheet(SHEETS.PARTICIPANTS);
        var r = findRowIndexByCol(sheet, 1, participantId, 'row:part:' + participantId);
        if (r < 2) return;
        var rowVals = sheet.getRange(r, 1, 1, HEADERS.Participants.length).getValues()[0];
        if (String(rowVals[1]) !== sessionId) return;
        var prevAck = Number(rowVals[6]) || 0;
        var nextAck = typeof ackVersion === 'number' && ackVersion > prevAck ? ackVersion : prevAck;
        sheet.getRange(r, 6, 1, 2).setValues([[lastSeenAt, nextAck]]);
      },

      setParticipantTokenHash: function (sessionId, participantId, newHash) {
        var sheet = getSheet(SHEETS.PARTICIPANTS);
        var r = findRowIndexByCol(sheet, 1, participantId, 'row:part:' + participantId);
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
        var nextRow = Math.max(2, sheet.getLastRow() + 1);
        sheet.getRange(nextRow, 1, 1, HEADERS.ControlLogs.length).setValues([objToRow(HEADERS.ControlLogs, row)]);
      },

      listParticipants: function (sessionId) {
        var sheet = getSheet(SHEETS.PARTICIPANTS);
        var lastRow = sheet.getLastRow();
        if (lastRow < 2) return [];
        var vals = sheet.getRange(2, 1, lastRow - 1, HEADERS.Participants.length).getValues();
        var out = [];
        for (var i = 0; i < vals.length; i++) {
          if (String(vals[i][1]) === sessionId) {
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
        if (startRow > lastRow) {
          return { rows: [], cursor: totalDataRows };
        }
        var count = lastRow - startRow + 1;
        var vals = sheet.getRange(startRow, 1, count, HEADERS.Answers.length).getValues();
        var out = [];
        for (var i = 0; i < vals.length; i++) {
          var obj = normalizeAnswerRow(vals[i]);
          if (obj.session_id === sessionId) {
            if (!participantId || obj.participant_id === participantId) {
              out.push(obj);
            }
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
