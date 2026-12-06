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
  }
];

if (typeof window !== 'undefined') {
  window.CLT_ACTIVITIES = CLT_ACTIVITIES;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = CLT_ACTIVITIES;
}
