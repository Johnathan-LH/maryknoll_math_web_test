/* Classroom Live Tracker V0.1 — Activity Registry (auto-generated from activities/registry.json by tools/build-gas.mjs) */
var CLT_ACTIVITIES = [
  {
    "id": "MATH-POC-001",
    "version": "0.1.0",
    "title": "Math Classroom Lab — 數學互動課堂",
    "description": "整數運算（A）、簡單代數（B）、簡單幾何（C），共 9 題。",
    "url": "activities/math-demo.html",
    "gasPage": "math-demo",
    "sections": [
      {
        "id": "A",
        "title": "Section A：整數運算",
        "questions": [
          {
            "id": "A1",
            "text": "1. 5 + 3 = ?",
            "answer": 8
          },
          {
            "id": "A2",
            "text": "2. 12 − 7 = ?",
            "answer": 5
          },
          {
            "id": "A3",
            "text": "3. −3 + 8 = ?",
            "answer": 5
          }
        ]
      },
      {
        "id": "B",
        "title": "Section B：簡單代數",
        "questions": [
          {
            "id": "B1",
            "text": "1. x + 3 = 7，求 x。",
            "answer": 4
          },
          {
            "id": "B2",
            "text": "2. 2x = 10，求 x。",
            "answer": 5
          },
          {
            "id": "B3",
            "text": "3. 3x + 1 = 10，求 x。",
            "answer": 3
          }
        ]
      },
      {
        "id": "C",
        "title": "Section C：簡單幾何",
        "questions": [
          {
            "id": "C1",
            "text": "1. 長方形長 5 cm、闊 3 cm，求面積。",
            "answer": 15
          },
          {
            "id": "C2",
            "text": "2. 正方形邊長 4 cm，求周界。",
            "answer": 16
          },
          {
            "id": "C3",
            "text": "3. 三角形底 6 cm、高 4 cm，求面積。",
            "answer": 12
          }
        ]
      }
    ]
  },
  {
    "id": "MATH-POC-002",
    "version": "0.1.0",
    "title": "極簡數學練習（SDK 跨教材驗證）",
    "description": "快速計算練習（與主教材共用同一套追蹤後端），共 2 題。",
    "url": "activities/second-demo.html",
    "gasPage": "second-demo",
    "sections": [
      {
        "id": "A",
        "title": "Section A：快速練習",
        "questions": [
          {
            "id": "A1",
            "text": "1. 6 × 7 = ?",
            "answer": 42
          }
        ]
      },
      {
        "id": "B",
        "title": "Section B：延伸",
        "questions": [
          {
            "id": "B1",
            "text": "1. 20 ÷ 4 = ?",
            "answer": 5
          }
        ]
      }
    ]
  },
  {
    "id": "MATH-CIRCLE-001",
    "version": "0.1.0",
    "title": "圓方程探究（互動課件）",
    "description": "從水平線與鉛垂線探究圓的標準式、相切、一般式與 DSE 題目（共 19 個檢查點）。",
    "url": "activities/circle-eq.html",
    "gasPage": "math-demo",
    "sections": [
      {
        "id": "A",
        "title": "Section A：標準式",
        "questions": [
          {
            "id": "A1",
            "text": "證明 1. 虛線 GP 是？",
            "answer": "r",
            "answerLabel": "半徑 r",
            "options": {
              "d": "直徑",
              "r": "半徑 r",
              "c": "弦"
            }
          },
          {
            "id": "A2",
            "text": "證明 2. 水平邊 GQ 的長是？",
            "answer": "xh",
            "answerLabel": "x − h",
            "options": {
              "xh": "x − h",
              "sum": "x + h",
              "yk": "y − k"
            }
          },
          {
            "id": "A3",
            "text": "證明 3. 鉛垂邊 QP 的長是？",
            "answer": "yk",
            "answerLabel": "y − k",
            "options": {
              "yk": "y − k",
              "sum": "y + k",
              "xh": "x − h"
            }
          },
          {
            "id": "A4",
            "text": "證明 4. 畢氏定理標準式是？",
            "answer": "std",
            "answerLabel": "(x − h)² + (y − k)² = r²",
            "options": {
              "std": "(x − h)² + (y − k)² = r²",
              "nor": "(x − h)² + (y − k)² = r",
              "diff": "(x − h)² − (y − k)² = r²"
            }
          },
          {
            "id": "A5",
            "text": "練習 (a) 圓心 (0, 0)，半徑 3",
            "answer": "(0,0),r=3",
            "answerLabel": "圓心 (0, 0)，半徑 r = 3"
          },
          {
            "id": "A6",
            "text": "練習 (b) 圓心 (1, 7)，半徑 6",
            "answer": "(1,7),r=6",
            "answerLabel": "圓心 (1, 7)，半徑 r = 6"
          },
          {
            "id": "A7",
            "text": "練習 (c) 圓心 (−2, 5)，半徑 10",
            "answer": "(-2,5),r=10",
            "answerLabel": "圓心 (−2, 5)，半徑 r = 10"
          },
          {
            "id": "A8",
            "text": "練習 (d) (x−4)²+(y−8)²=144 讀圓心半徑",
            "answer": "(4,8),r=12",
            "answerLabel": "圓心 (4, 8)，半徑 r = 12"
          },
          {
            "id": "A9",
            "text": "練習 (e) x²+(y+6)²=9 讀圓心半徑",
            "answer": "(0,-6),r=3",
            "answerLabel": "圓心 (0, −6)，半徑 r = 3"
          },
          {
            "id": "A10",
            "text": "練習 (f) 4(x−2)²+4(y+5)²=64 讀圓心半徑",
            "answer": "(2,-5),r=4",
            "answerLabel": "圓心 (2, −5)，半徑 r = 4"
          }
        ]
      },
      {
        "id": "B",
        "title": "Section B：相切",
        "questions": [
          {
            "id": "B1",
            "text": "相切時圓心到直線的距離與半徑關係",
            "answer": "eq",
            "answerLabel": "距離等於半徑",
            "options": {
              "lt": "距離小於半徑",
              "eq": "距離等於半徑",
              "gt": "距離大於半徑"
            }
          },
          {
            "id": "B2",
            "text": "水平切線切點 x 坐標等於？",
            "answer": "h",
            "answerLabel": "圓心的 x，也就是 h",
            "options": {
              "h": "圓心的 x，也就是 h",
              "k": "圓心的 y，也就是 k",
              "r": "半徑 r"
            }
          },
          {
            "id": "B3",
            "text": "鉛垂切線切點 y 坐標等於？",
            "answer": "k",
            "answerLabel": "k",
            "options": {
              "h": "h",
              "k": "k",
              "r": "r"
            }
          },
          {
            "id": "B4",
            "text": "(x−1)²+(y+2)²=9 兩條水平切線 y",
            "answer": "y=1,-5",
            "answerLabel": "y = 1 及 y = −5"
          },
          {
            "id": "B5",
            "text": "鉛垂線 x=4 切圓之切點坐標",
            "answer": "(4,-2)",
            "answerLabel": "(4, −2)"
          }
        ]
      },
      {
        "id": "C",
        "title": "Section C：一般式與圓心公式",
        "questions": [
          {
            "id": "C1",
            "text": "歸納一般式 x²+y²+Dx+Ey+F=0 圓心公式",
            "answer": "neghalf",
            "answerLabel": "(D/−2, E/−2)",
            "options": {
              "de": "(D, E)",
              "half": "(D/2, E/2)",
              "neghalf": "(D/−2, E/−2)",
              "neg": "(−D, −E)"
            }
          }
        ]
      },
      {
        "id": "D",
        "title": "Section D：DSE 簡易短題目",
        "questions": [
          {
            "id": "D1",
            "text": "2012 DSE Q17(a) 圓 C 方程標準式",
            "answer": "(6,10),r=10",
            "answerLabel": "圓心 (6, 10)，半徑 r = 10"
          }
        ]
      },
      {
        "id": "E",
        "title": "Section E：DSE 進階題目",
        "questions": [
          {
            "id": "E1",
            "text": "2026 DSE Q16(a) 圓 C 方程標準式",
            "answer": "(-6,9),r2=170",
            "answerLabel": "圓心 (−6, 9)，r² = 170"
          },
          {
            "id": "E2",
            "text": "2026 DSE Q16(b) ΔHPR 是否直角三角形",
            "answer": "no",
            "answerLabel": "不是",
            "options": {
              "yes-h": "是，直角在 H",
              "yes-p": "是，直角在 P 或 R",
              "no": "不是"
            }
          }
        ]
      }
    ]
  }
];

if (typeof window !== 'undefined') {
  window.CLT_ACTIVITIES = CLT_ACTIVITIES;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = CLT_ACTIVITIES;
}
