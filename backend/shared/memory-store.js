/* Classroom Live Tracker V0.1 — In-Memory / LocalStorage Store
 * Implements the exact Store Interface shared with SheetsStore.
 */
var CLTMemoryStore = (function () {
  'use strict';

  function emptyData() {
    return {
      sessions: [],
      participants: [],
      answers: [],
      classroomStates: [],
      controlLogs: []
    };
  }

  function create(options) {
    var opts = options || {};
    var loadFn = opts.load || null;
    var saveFn = opts.save || null;
    var mem = opts.initial ? JSON.parse(JSON.stringify(opts.initial)) : emptyData();

    function readDb() {
      if (loadFn) {
        var d = loadFn();
        if (d && typeof d === 'object') {
          d.sessions = d.sessions || [];
          d.participants = d.participants || [];
          d.answers = d.answers || [];
          d.classroomStates = d.classroomStates || [];
          d.controlLogs = d.controlLogs || [];
          return d;
        }
        return emptyData();
      }
      return mem;
    }

    function writeDb(db) {
      if (saveFn) {
        saveFn(db);
      } else {
        mem = db;
      }
    }

    function copy(x) {
      return x === undefined || x === null ? null : JSON.parse(JSON.stringify(x));
    }

    return {
      reset: function () {
        writeDb(emptyData());
      },
      dump: function () {
        return copy(readDb());
      },
      getSessionByJoinCode: function (joinCode) {
        var db = readDb();
        var activeMatch = null;
        var lastMatch = null;
        for (var i = 0; i < db.sessions.length; i++) {
          if (String(db.sessions[i].join_code) === String(joinCode)) {
            lastMatch = db.sessions[i];
            if (db.sessions[i].status === 'ACTIVE') {
              activeMatch = db.sessions[i];
            }
          }
        }
        return copy(activeMatch || lastMatch);
      },
      getSession: function (sessionId) {
        var db = readDb();
        for (var i = 0; i < db.sessions.length; i++) {
          if (db.sessions[i].session_id === sessionId) {
            return copy(db.sessions[i]);
          }
        }
        return null;
      },
      insertSession: function (row) {
        var db = readDb();
        db.sessions.push(copy(row));
        writeDb(db);
      },
      updateSession: function (sessionId, patch) {
        var db = readDb();
        for (var i = 0; i < db.sessions.length; i++) {
          if (db.sessions[i].session_id === sessionId) {
            var keys = Object.keys(patch);
            for (var k = 0; k < keys.length; k++) {
              db.sessions[i][keys[k]] = patch[keys[k]];
            }
            writeDb(db);
            return copy(db.sessions[i]);
          }
        }
        return null;
      },
      getStateRow: function (sessionId) {
        var db = readDb();
        for (var i = 0; i < db.classroomStates.length; i++) {
          if (db.classroomStates[i].session_id === sessionId) {
            return copy(db.classroomStates[i]);
          }
        }
        return null;
      },
      putStateRow: function (row) {
        var db = readDb();
        var found = false;
        for (var i = 0; i < db.classroomStates.length; i++) {
          if (db.classroomStates[i].session_id === row.session_id) {
            db.classroomStates[i] = copy(row);
            found = true;
            break;
          }
        }
        if (!found) {
          db.classroomStates.push(copy(row));
        }
        writeDb(db);
      },
      findParticipantByTokenHash: function (tokenHash) {
        if (!tokenHash || tokenHash === 'RELEASED' || tokenHash === 'RESET') return null;
        var db = readDb();
        for (var i = 0; i < db.participants.length; i++) {
          if (db.participants[i].token_hash === tokenHash) {
            return copy(db.participants[i]);
          }
        }
        return null;
      },
      findParticipant: function (sessionId, identifier) {
        var db = readDb();
        for (var i = 0; i < db.participants.length; i++) {
          var p = db.participants[i];
          if (p.session_id === sessionId && p.student_identifier === identifier && p.token_hash !== 'RESET') {
            return copy(p);
          }
        }
        return null;
      },
      getParticipantById: function (sessionId, participantId) {
        var db = readDb();
        for (var i = 0; i < db.participants.length; i++) {
          var p = db.participants[i];
          if (p.session_id === sessionId && p.participant_id === participantId) {
            return copy(p);
          }
        }
        return null;
      },
      insertParticipant: function (row) {
        var db = readDb();
        db.participants.push(copy(row));
        writeDb(db);
      },
      updateParticipantSeen: function (sessionId, participantId, lastSeenAt, ackVersion) {
        var db = readDb();
        for (var i = 0; i < db.participants.length; i++) {
          var p = db.participants[i];
          if (p.session_id === sessionId && p.participant_id === participantId) {
            p.last_seen_at = lastSeenAt;
            if (typeof ackVersion === 'number' && ackVersion > (Number(p.last_acknowledged_state_version) || 0)) {
              p.last_acknowledged_state_version = ackVersion;
            }
            writeDb(db);
            return;
          }
        }
      },
      setParticipantTokenHash: function (sessionId, participantId, newHash) {
        var db = readDb();
        for (var i = 0; i < db.participants.length; i++) {
          var p = db.participants[i];
          if (p.session_id === sessionId && p.participant_id === participantId) {
            p.token_hash = newHash;
            writeDb(db);
            return true;
          }
        }
        return false;
      },
      hasEvent: function (eventId) {
        var db = readDb();
        for (var i = 0; i < db.answers.length; i++) {
          if (db.answers[i].event_id === eventId) {
            return true;
          }
        }
        return false;
      },
      appendAnswers: function (rows) {
        if (!rows || !rows.length) return;
        var db = readDb();
        for (var i = 0; i < rows.length; i++) {
          db.answers.push(copy(rows[i]));
        }
        writeDb(db);
      },
      appendControlLog: function (row) {
        var db = readDb();
        db.controlLogs.push(copy(row));
        writeDb(db);
      },
      listControlLogs: function (sessionId) {
        var db = readDb();
        var out = [];
        for (var i = 0; i < db.controlLogs.length; i++) {
          if (db.controlLogs[i].session_id === sessionId) {
            out.push(copy(db.controlLogs[i]));
          }
        }
        return out;
      },
      listParticipants: function (sessionId) {
        var db = readDb();
        var out = [];
        for (var i = 0; i < db.participants.length; i++) {
          if (db.participants[i].session_id === sessionId && db.participants[i].token_hash !== 'RESET') {
            out.push(copy(db.participants[i]));
          }
        }
        return out;
      },
      listAnswers: function (sessionId, cursor, participantId) {
        var db = readDb();
        var start = typeof cursor === 'number' && cursor > 0 ? cursor : 0;
        var out = [];
        for (var i = start; i < db.answers.length; i++) {
          var a = db.answers[i];
          if (a.session_id === sessionId) {
            if (!participantId || a.participant_id === participantId) {
              out.push(copy(a));
            }
          }
        }
        return {
          rows: out,
          cursor: db.answers.length
        };
      },
      listSessions: function () {
        var db = readDb();
        var out = copy(db.sessions) || [];
        out.sort(function (a, b) {
          return String(b.created_at).localeCompare(String(a.created_at));
        });
        return out;
      },
      getStorageStats: function () {
        var db = readDb();
        var activeSessions = 0;
        var endedSessions = 0;
        for (var i = 0; i < db.sessions.length; i++) {
          if (db.sessions[i].status === 'ENDED') endedSessions += 1;
          else activeSessions += 1;
        }
        return {
          sessions: db.sessions.length,
          activeSessions: activeSessions,
          endedSessions: endedSessions,
          participants: db.participants.length,
          answers: db.answers.length,
          controlLogs: db.controlLogs.length,
          archivedSessions: (db.archived && Array.isArray(db.archived.sessions)) ? db.archived.sessions.length : 0,
          archiveConfigured: true,
          archiveSpreadsheetUrl: ''
        };
      },
      archiveEndedSessions: function (sessionIds) {
        var db = readDb();
        var idSet = Object.create(null);
        for (var i = 0; i < (sessionIds || []).length; i++) {
          idSet[String(sessionIds[i])] = true;
        }
        if (!db.archived) {
          db.archived = emptyData();
        }
        function partition(list, archList) {
          var keep = [];
          var moved = 0;
          for (var j = 0; j < list.length; j++) {
            var item = list[j];
            if (idSet[String(item.session_id)]) {
              archList.push(copy(item));
              moved += 1;
            } else {
              keep.push(item);
            }
          }
          return { keep: keep, moved: moved };
        }
        var pSess = partition(db.sessions, db.archived.sessions);
        var pPart = partition(db.participants, db.archived.participants);
        var pAns = partition(db.answers, db.archived.answers);
        var pState = partition(db.classroomStates, db.archived.classroomStates);
        var pLogs = partition(db.controlLogs, db.archived.controlLogs);

        db.sessions = pSess.keep;
        db.participants = pPart.keep;
        db.answers = pAns.keep;
        db.classroomStates = pState.keep;
        db.controlLogs = pLogs.keep;
        writeDb(db);

        return {
          archivedSessions: pSess.moved,
          archivedParticipants: pPart.moved,
          archivedAnswers: pAns.moved,
          archivedClassroomStates: pState.moved,
          archivedControlLogs: pLogs.moved,
          remainingSessions: db.sessions.length,
          archiveSpreadsheetId: 'demo-local-archive',
          archiveSpreadsheetUrl: ''
        };
      }
    };
  }

  return {
    create: create
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = CLTMemoryStore;
}
