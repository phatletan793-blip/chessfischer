# ChessFischer

**Live:** https://phatletan793-blip.github.io/chessfischer/ - GitHub Pages, nhanh main, thu muc goc. Repo: https://github.com/phatletan793-blip/chessfischer

Website + engine phân tích cờ vua chạy hoàn toàn trong trình duyệt, rebrand từ ChessHv3.

- Landing page điện ảnh: **đúng model scan của Olivia gửi** — Bobby Fischer ngồi sau bàn cờ, tay đan vào nhau, không thêm tay hay bàn cờ dựng tay nào. Ánh sáng studio, parallax chuột, tượng xoay nhẹ.
- Trang phân tích thật: `analyze/` (bundle đã rebrand, engine torch wasm 26 MB).
- Không upload, không tài khoản: mọi thứ chạy local trong tab.

## Thử nước đi (kiểu chess.com) — luôn bật

Bàn cờ trong tab phân tích **luôn là bàn chơi được**, không có nút bật/tắt, không cần bấm gì trước:

- **Click quân → click ô đích**. Chấm xanh ở ô hợp lệ, viền đỏ ở ô ăn quân. Luật đi do chess.js giữ (nhập thành, bắt tốt qua đường, phong cấp).
- **Bám theo khung review**: FEN lấy từ React fiber của bảng, nên đứng ở bất kỳ nước nào của ván rồi đi thử cũng đúng. Bấm ⏮◀▶⏭ hay phím ←/→ là bàn thử nhảy theo vị trí mới và xoá dòng thử cũ.
- **Chấm điểm từng nước** theo mô hình win-probability của chess.com: ★ Nước tốt nhất, ✓ Xuất sắc, ● Tốt, ?! Thiếu chính xác, ? Sai lầm, ?? Sai nghiêm trọng. Huy hiệu hiện trên ô vừa đi và trong danh sách nước.
- **3 dòng gợi ý** (MultiPV 3): nước đầu + biến 5 nước + điểm, đọc theo góc nhìn Trắng.
- **Thanh eval** của app cập nhật theo thế cờ đang thử, **mũi tên xanh** vẽ nước mạnh nhất, dòng trạng thái ghi `Nước tốt nhất: <nước> (<điểm>)`.
- **↺ Về vị trí đang xem** trả bàn thử về đúng vị trí review đang đứng.
- **Mobile (≤760px)**: panel thu thành thanh gọn ở đáy màn hình, chạm vào thanh để mở 3 dòng gợi ý và danh sách nước.

Kỹ thuật:

- Overlay `.cf-try-layer` phủ lên `.board-stage`; quân của bảng review bị ẩn (`.board-stage.cf-live [id^="chessboard-piece-"]`) vì overlay vẽ lại quân bằng chính SVG của app — nhờ vậy nhìn không lệch một pixel nào.
- Engine: Worker riêng mở `./engine/torch.js` bằng UCI thuần (`UseDeclarativePositionCommand false` + `position fen …` + `go depth 12`). Chỉ một search chạy tại một thời điểm, request mới thay request cũ; vị trí phải đứng yên 220 ms mới bắt đầu search, nên kéo thanh tua nước không làm panel bị trễ.

## Ảnh trong mục 01

- `assets/fischer.jpg` — Bobby Fischer, 1972, ảnh của Bert Verhoeff cho Anefo, **CC0 / public domain**, lấy từ Wikimedia Commons (`File:Bobby Fischer 1972.jpg`). Ảnh gốc 1455×1983, cắt còn 900×1226 JPEG q0.86 (171 KB).
- Câu nói kèm theo: “Chess is war over the board. The object is to crush the opponent’s mind.” — Bobby Fischer.

## Cấu trúc

```
chessfischer/
├── index.html              landing page
├── assets/
│   ├── site.css            toàn bộ style
│   ├── scene.js            studio đèn, camera, vương miện, con cá bơi trên đầu
│   ├── model.glb           tượng Fischer tại bàn cờ (45,8 MB, texture đã nén)
│   ├── crown.glb           vương miện đen-vàng (45,4 MB, texture đã nén)
│   ├── logo.png            mark cá + vua (nav, hero mobile, dev card)
│   ├── logo.svg            favicon
│   └── og.png              ảnh social 1200×630
├── vendor/
│   ├── three.module.js     Three.js r170 (vendored, không cần CDN)
│   ├── GLTFLoader.js       loader GLB, import path đã trỏ về vendor
│   └── BufferGeometryUtils.js

├── analyze/                app phân tích (engine + UI)
│   ├── index.html
│   ├── assets/             bundle đã rebrand + try-move.js
│   ├── vendor/chess.js     chess.js 1.0 (luật cờ cho chế độ thử nước)
│   ├── engine/             torch.js + torch.wasm
│   └── sound/
└── tools/serve.mjs         static server để chạy local
```

## Chạy

```bash
cd chessfischer
node tools/serve.mjs          # http://localhost:4321
```

Hoặc mở `index.html` bằng bất kỳ static server nào (ES module + wasm cần http(s), không chạy được qua `file://`).

## Đã đổi so với source gốc

| Mục | tên |
| --- | --- |
| Tên | **ChessFischer** (title, nav, footer, bundle) |
| Dev | **phatletan793-blip** → https://github.com/phatletan793-blip |
| Logo | `assets/logo.png` — đúng artwork cá + vua, đã crop sát viền |
| Ngôn ngữ mặc định | fr | **vi** (thêm bản dịch tiếng Việt đầy đủ 74 khoá) |
| LocalStorage | `chessfischer_*` |
| Câu nói | **“I hate chess.” — Bobby Fischer** (hero, marquee, footer) |
| Coach | **+ Coach Fischer** — avatar đúng ảnh chân dung chì `analyze/assets/coach-fisher.png`, mặc định chọn sẵn, chọn được trong panel Coach |
| Hero | nguyên bản model scan Fischer (người + bàn cờ + quân), không thêm geometry nào khác |

## Ghi chú

- Ba.js được vendor sẵn; không có build step, không npm install.
- Cảnh 3D tự tắt dưới 720 px và nhường chỗ cho art tĩnh để trang nhẹ trên mobile; desktop và tablet vẫn chạy WebGL.
- `analyze/engine/torch.js` chỉ được sửa đúng 1 chỗ: `chesshV3ID` → `chessfischerID`. Đừng bao giờ ghi lại file này bằng PowerShell — nó là JS một dòng 192 KB, PowerShell cắt mất phần đuôi và engine sẽ load mà không phân tích được.
- Model: GLB gốc 78 MB (3 texture 4096², 904k vertex, 1,5M tam giác) → texture nén còn 2048 albedo JPEG q0.90, 2048 normal q0.95, 1024 metallic-roughness q0.90 (1,05 MB), đóng gói lại thành GLB 45,8 MB. Phần nặng còn lại là mesh gốc chưa decimate — muốn nhẹ hơn thì decimate về ~150k tam giác rồi thay `assets/model.glb`.
- Model là **cả pho tượng** (người + bàn + bàn cờ + quân + ghế nằm trong scan), không phải bust trần: `scene.js` đo bounding box rồi scale theo chiều cao 1,34 và đặt tâm vào `headPivot`, nên thay GLB khác chỉ cần đổi file.
- Con cá trong hero là **hình học dựng bằng tay** trong `assets/scene.js` (thân lathe dẹt teal, vây đuôi/lưng/hậu môn extrude vàng, mắt vành vàng) — bay vòng trên đỉnh vương miện, tâm (0,105 / 2,66 / −0,085), bán kính 0,30 × 0,24, tốc độ 0,5 rad/s, luôn giữ profile với camera, đuôi quẫy 7,5 rad/s, có PointLight riêng.
- Vương miện: `assets/crown.glb` (scan gốc 74 MB, 886k vertex, 1,5M tam giác, 3 texture 4096² → nén còn 2048 albedo / 2048 normal / 1024 MR, 1,2 MB; GLB 45,4 MB). Chuẩn hoá về tâm đáy, scale 0,52 / 1,105 ≈ 0,47, đặt tại (0,105 / 0,54 / −0,285) trong `headPivot`, nghiêng theo đầu (x −0,18, z −0,08) — nên nó lắc cùng tượng chứ không nổi lơ lửng.
- Cảnh chỉ gồm đúng model đó: không bàn cờ dựng tay, không tay procedural, không cá. Bàn cờ và quân trong ảnh là của chính model.
- Tư thế: giữ nguyên như scan (khuỷu trên bàn, tay đan). Camera đặt lệch phải để chữ bên trái đọc được, tượng xoay ±2° theo chuột, có nhịp thở.
- Model nằm trên `stage` (x 2.06, y −0.22), scale theo chiều cao bounding box để luôn đúng tỉ lệ dù thay model khác.
- Coach Fischer dùng đúng file ảnh chân dung chì làm avatar, là coach mặc định ở lần mở đầu tiên; giọng đọc dùng asset coach sẵn có của engine.
- `prefers-reduced-motion` được tôn trọng: cảnh render một khung hình tĩnh.
- Font: Clash Display + Satoshi (Fontshare), Be Vietnam Pro (Google Fonts) cho tiếng Việt.
