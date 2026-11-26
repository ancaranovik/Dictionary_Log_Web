# Phân tích ảnh hưởng: chuyển từ local-only sang tài khoản và lưu trữ đám mây

*Ngày: 27/11/2026. Trạng thái: **phần backend Supabase (mục 2, 3, 4, 10 và kế hoạch) đã bị thay thế** bởi `2026-11-27-firebase-architecture.md`. Lý do: Supabase Free tạm dừng project khi ít hoạt động, không hợp với một website học tập được dùng thưa thớt. Các mục đa ngôn ngữ, câu ví dụ, motion, preview và chế độ khách vẫn còn hiệu lực.*

## 1. Thay đổi cốt lõi

| | Trước (đã chốt) | Bây giờ |
|---|---|---|
| Tài khoản | Không đăng nhập | Đăng ký, đăng nhập, dữ liệu riêng từng tài khoản |
| Lưu trữ | `localStorage` trên một trình duyệt | Cơ sở dữ liệu trên đám mây, đồng bộ giữa các thiết bị |
| Ai tính điểm | Trình duyệt | Máy chủ là nguồn sự thật (xem mục 4) |
| "Ngày" để tính streak và giới hạn điểm | Giờ máy | Múi giờ lưu trong tài khoản |
| Ngôn ngữ | Giao diện EN, nghĩa VN | Tách **ngôn ngữ giao diện** và **ngôn ngữ dịch từ vựng**, mở rộng tới 8 ngôn ngữ |
| Nội dung | 80 từ | 80 từ, cộng câu ví dụ và bản dịch được quản lý riêng |
| Hosting | GitHub Pages | Vẫn là GitHub Pages cho frontend, cộng một dịch vụ backend |

**Hệ quả lớn nhất:** ứng dụng không còn là "một trang tĩnh tự đủ". Nó trở thành frontend tĩnh nói chuyện với một backend có xác thực. Những thứ trước đây đơn giản (lưu tiến độ, tính streak) giờ phải tính tới đồng bộ, xung đột giữa thiết bị, mạng chập chờn và phân quyền.

## 2. Đánh giá Supabase

**Kết luận: phù hợp, nên chọn.** Supabase cung cấp đủ ba thứ cần (Auth, Postgres, phân quyền theo dòng) và dùng được trực tiếp từ một trang tĩnh trên GitHub Pages.

**Điểm mạnh**
- **Auth sẵn có:** email/mật khẩu, magic link, đăng nhập Google. Có xác minh email và đặt lại mật khẩu.
- **Postgres thật:** dữ liệu học tập là dữ liệu quan hệ (người dùng × từ × sự kiện), hợp với SQL hơn với kho tài liệu như Firestore.
- **Row Level Security (RLS):** phân quyền ngay trong cơ sở dữ liệu. Mỗi người chỉ đọc và ghi được dòng của mình, kể cả khi ai đó gọi API trực tiếp, không qua giao diện.
- **Hàm Postgres (RPC):** đặt logic chấm điểm, giới hạn theo ngày và streak ở máy chủ, chạy trong một giao dịch duy nhất.
- **Gọi trực tiếp từ GitHub Pages:** dùng `supabase-js` từ trang tĩnh, không cần máy chủ riêng.

**Rủi ro và điều cần lưu ý**
- **Dự án miễn phí bị tạm dừng khi không hoạt động:** nếu cả tuần không có hoạt động cơ sở dữ liệu, dự án Free bị pause và chỉ mở lại thủ công. Với ứng dụng học tập, vào kỳ nghỉ có thể không ai dùng. Hướng xử lý: dùng gói trả phí khi chạy thật, hoặc chấp nhận rủi ro ở giai đoạn thử nghiệm.
- **Giới hạn gói miễn phí:** khoảng 500 MB cơ sở dữ liệu, 50.000 người dùng hoạt động mỗi tháng, 5 GB băng thông. Thừa cho giai đoạn đầu. Cần kiểm tra lại trên trang giá chính thức trước khi chốt.
- **Thay đổi năm 2026:** dự án mới tạo sau 30/5/2026 phải tự khai báo quyền (Postgres grants) để API truy cập được bảng. Đây cũng là điều tốt cho bảo mật, nhưng phải nằm trong migration ngay từ đầu.
- **Đăng nhập OAuth và địa chỉ trang:**
  - Cần khai báo URL GitHub Pages (và cả `localhost` để phát triển) trong danh sách địa chỉ chuyển hướng được phép.
  - GitHub Pages không hỗ trợ định tuyến phía máy chủ, nên dùng hash router (`/#/dictionary`) hoặc mẹo `404.html`. Tôi đề xuất hash router: đơn giản và không lỗi khi tải lại trang.
- **Khóa công khai (anon/publishable key):** khóa này nằm trong mã frontend và **được phép công khai**. Bảo mật dựa hoàn toàn vào RLS. Khóa `service_role` tuyệt đối không bao giờ được đưa vào frontend hay repo.

**Các phương án khác đã cân nhắc**

| Phương án | Vì sao không chọn |
|---|---|
| Firebase (Auth + Firestore) | Tốt, nhưng dữ liệu dạng tài liệu khó truy vấn thống kê (theo chủ đề, theo ngày), và luật bảo mật kém rõ ràng hơn RLS. Phụ thuộc Google |
| Appwrite Cloud | Tương tự Supabase nhưng hệ sinh thái nhỏ hơn, ít tài liệu cho trường hợp này |
| PocketBase / backend tự viết | Cần thuê và vận hành máy chủ riêng, trái với mục tiêu chỉ dùng GitHub Pages |

## 3. Mô hình dữ liệu đề xuất

**Nguyên tắc:** nội dung học (thuật ngữ, bản dịch, ví dụ) là **file tĩnh trong repo**, được review qua pull request. Chỉ **dữ liệu của người học** nằm trong cơ sở dữ liệu. Nhờ vậy dữ liệu gốc không bao giờ bị sửa từ ứng dụng, và mỗi thay đổi nội dung đều có lịch sử.

```
content/ (tĩnh, trong repo, đi kèm bản build)
  terms.json                 id, code, term, ipa, en_definition, topic  (nguyên văn glossary)
  translations/vi.json       nghĩa tiếng Việt (nguyên văn glossary), status: source
  translations/<lang>.json   bản dịch thêm sau, status: draft | reviewed
  examples/en.json           2–3 câu ví dụ mỗi từ, status: draft | reviewed
  examples/<lang>.json       bản dịch câu ví dụ
  pairs.json, topics.json
i18n/ui/<lang>.json          chuỗi giao diện
```

```
Supabase (dữ liệu người học, tất cả bật RLS: user_id = auth.uid())
  profiles        id (= auth user), display_name, ui_language, translation_language,
                  timezone (IANA, ví dụ "Asia/Ho_Chi_Minh"), daily_goal_xp,
                  current_streak, best_streak, last_active_date, xp_total, onboarded_at
  word_progress   user_id, term_id, score, status, typed_unaided, due_at,
                  last_seen_at, recent_results (3 kết quả gần nhất)
  word_daily      user_id, term_id, local_date, plus_points, minus_points   ← giới hạn ±20/ngày
  daily_stats     user_id, local_date, xp, sessions, answers                ← streak, mục tiêu ngày
  bookmarks       user_id, term_id, created_at
  review_events   user_id, term_id, game, result, mastery_delta, xp, local_date, created_at
                  (lịch sử học tập; chỉ thêm, không sửa)
```

`term_id` là slug ổn định (`demurrage`), không phải số thứ tự, để thêm từ mới không làm lệch dữ liệu cũ.

## 4. Ai tính điểm: trình duyệt hay máy chủ?

**Đề xuất: máy chủ (một hàm Postgres `record_answer`).**

Trình duyệt gửi "người dùng trả lời từ X trong trò Y với kết quả Z". Hàm phía máy chủ, trong một giao dịch:
1. Lấy múi giờ trong profile và tính `local_date` theo giờ máy chủ (không tin giờ của máy người dùng).
2. Tra bảng điểm theo trò chơi, áp giới hạn +20/−20 mỗi từ mỗi ngày (`word_daily`).
3. Cập nhật `word_progress`: điểm, trạng thái, điều kiện Typing để lên Mastered, hạn ôn.
4. Cộng XP, cập nhật `daily_stats` và streak.
5. Ghi `review_events`.

**Vì sao:**
- **Đồng bộ nhiều thiết bị:** hai thiết bị cùng trả lời một lúc vẫn không vượt giới hạn ngày, vì mọi phép tính diễn ra ở một nơi, trong một giao dịch.
- **Quy tắc ở một chỗ:** bảng điểm (file cấu hình trung tâm đã thống nhất) trở thành một bảng `scoring_config` trong cơ sở dữ liệu. Frontend đọc bảng này để *hiển thị* trước kết quả, nhưng máy chủ mới là nơi quyết định.
- **Không cần lo gian lận:** không có bảng xếp hạng nên gian lận chỉ ảnh hưởng chính người đó. Lợi ích thật nằm ở tính nhất quán.

**Đánh đổi:**
- Mỗi câu trả lời cần một lần gọi mạng.
- Giao diện vẫn phản hồi ngay (đúng/sai, XP dự kiến) rồi đối chiếu với kết quả máy chủ khi có.
- Khi mất mạng, câu trả lời được xếp hàng trong trình duyệt và gửi lại sau (mỗi sự kiện có `client_event_id` để không bị tính hai lần).

## 5. Múi giờ, streak và chuyển ngày

- **Gợi ý tự động:** lúc onboarding, lấy múi giờ từ `Intl.DateTimeFormat().resolvedOptions().timeZone`. Người dùng xác nhận hoặc đổi. Lưu dạng IANA, không lưu độ lệch (`+07:00`), để xử lý được giờ mùa hè.
- **"Ngày học":** luôn là ngày lịch theo múi giờ trong tài khoản, tính ở máy chủ. Mỗi sự kiện lưu sẵn `local_date` của nó, nên lịch sử không đổi khi người dùng đổi múi giờ.
- **Streak:**
  - Ngày hoạt động mới đúng bằng ngày hoạt động gần nhất + 1 thì streak +1. Cùng ngày thì không đổi. Cách quá một ngày thì streak về 1.
  - Streak hiển thị được tính lại khi mở ứng dụng. Nếu hôm qua (theo múi giờ tài khoản) không học, hiển thị 0 nhưng vẫn giữ kỷ lục.
- **Đổi múi giờ:**
  - *Chuyển sang múi giờ phía tây* (ví dụ từ Việt Nam sang Mỹ): ngày địa phương có thể lùi về hôm qua. Quy tắc: `local_date` mới không bao giờ nhỏ hơn `last_active_date`. Lùi thì coi như vẫn là ngày đã ghi, nên không nhân đôi giới hạn điểm và không phá streak.
  - *Chuyển sang múi giờ phía đông:* ngày có thể nhảy tới. Hoạt động ngay sau đó tính là ngày mới; ngày bị "nuốt" không làm đứt streak, vì khoảng cách vẫn là 1.
  - Để tránh lạm dụng, chỉ cho đổi múi giờ **một lần mỗi 24 giờ**. Trong Settings hiển thị giờ địa phương hiện tại để người dùng kiểm tra.
- **Nhiều thiết bị khác múi giờ:** không thành vấn đề, vì múi giờ thuộc về tài khoản, không thuộc về thiết bị.
- **Tên múi giờ cũ (alias):** đã gặp trong lúc kiểm thử mockup. Edge báo múi giờ Việt Nam là `Asia/Saigon`, trong khi tên chuẩn là `Asia/Ho_Chi_Minh`, và danh sách múi giờ của chính Edge chỉ có tên cũ. Quy tắc:
  - Luôn lưu tên chuẩn ở máy chủ.
  - So sánh múi giờ sau khi chuẩn hóa tên.
  - Không bao giờ thay bằng một thành phố khác có cùng độ lệch giờ, vì quy tắc giờ mùa hè có thể khác.
- **Qua nửa đêm khi đang chơi:** mỗi câu trả lời được xếp vào ngày lúc nó được gửi. Màn tổng kết có thể ghi "streak đã sang ngày mới".

## 6. Đa ngôn ngữ

**Hai khái niệm tách biệt**
- **Ngôn ngữ giao diện (UI language):** nút, menu, thông báo, hướng dẫn.
- **Ngôn ngữ dịch từ vựng (translation language):** nghĩa dịch của thuật ngữ và câu ví dụ. Định nghĩa tiếng Anh luôn hiển thị, vì đây là ứng dụng học tiếng Anh.

Hai lựa chọn này độc lập: một người có thể dùng giao diện tiếng Anh nhưng xem nghĩa tiếng Việt.

**Kỹ thuật**
- Chuỗi giao diện lưu theo khóa (`practice.start`) trong `i18n/ui/<lang>.json`, dùng định dạng ICU cho số nhiều và biến.
- Ngày giờ và số dùng `Intl`.
- Font: tiếng Trung, Nhật, Hàn cần font riêng (Noto Sans SC/JP/KR), chỉ tải khi chọn ngôn ngữ đó.
- Bố cục phải chịu được chữ dài hơn: tiếng Đức thường dài hơn tiếng Anh 30%.

**Quy tắc nội dung**
- **Không sửa dữ liệu gốc.** `vi.json` lấy nguyên văn từ glossary với `status: source`.
- Ngôn ngữ mới chỉ hiện cho người dùng khi **tất cả** mục đã `reviewed`. Bản nháp chỉ thấy trong chế độ preview.
- **Thiếu bản dịch cho một mục:** hiển thị định nghĩa tiếng Anh kèm ghi chú, không tự dịch máy lúc chạy.
- **Trò chơi phụ thuộc ngôn ngữ dịch:** Multiple Choice "Term → meaning" và Matching chỉ mở cho ngôn ngữ đã có đủ bản dịch. Nếu chưa đủ, dùng định nghĩa tiếng Anh.

**Lộ trình:** EN + VI trước, rồi tới zh, ja, ko, de, fr, es khi đã có người kiểm duyệt.

## 7. Câu ví dụ

- 80 từ × 2–3 câu = khoảng 160–240 câu tiếng Anh, cộng bản dịch cho mỗi ngôn ngữ.
- **Lưu riêng:** `content/examples/en.json` và `content/examples/<lang>.json`. Định nghĩa gốc không bị đụng tới.
- Mỗi câu có `status` (`draft` → `reviewed`), `reviewer` và ngày duyệt. Chỉ câu `reviewed` mới xuất hiện trong bản chính thức.
- Tôi có thể soạn bản nháp đúng ngữ cảnh nghiệp vụ, nhưng **cần một người có chuyên môn Logistics hoặc giảng viên kiểm tra** trước khi đánh dấu `reviewed`. Đặc biệt với các từ dễ nhầm như Demurrage và Detention: cách dùng thực tế khác nhau giữa các hãng tàu và khu vực.
- Mockup hiện có câu ví dụ **nháp** cho một số từ để bạn xem cách trình bày.

## 8. Chuyển động, loading và minh họa

**Chuyển động**
- Chỉ animate `transform` và `opacity`, dùng các mức thời lượng và đường cong thống nhất.
- Luôn tôn trọng `prefers-reduced-motion`.
- Chuyển trang dùng View Transitions API: trình duyệt hỗ trợ thì mượt, không hỗ trợ thì chuyển trang bình thường, không lỗi.

**Loading**
- Màn loading có thương hiệu chỉ hiện khi thực sự đang chờ (khởi động ứng dụng, kiểm tra phiên đăng nhập, tải tiến độ học).
- Không có thời gian chờ giả. Màn loading chỉ xuất hiện nếu việc tải kéo dài quá khoảng 300 ms, để tải nhanh thì không bị nháy màn hình.
- Skeleton cho danh sách từ, trang Progress và chi tiết từ khi dữ liệu người dùng đang về.

**Minh họa:** SVG kèm CSS animation đặt ngay trong file. Nhẹ hơn nhiều so với GIF, nét ở mọi kích thước, đổi màu theo token, và không cần thư viện như Lottie (khoảng 60 KB trở lên).

## 9. Chế độ preview cho nhà phát triển

- Nút chuyển trạng thái trong mockup cũ gọi hàm khởi tạo lại lượt chơi, nên bấm vào là mất lượt đang chơi. Đây là lỗi thiết kế của mockup.
- **Đã sửa trong mockup:** màn chơi bình thường không còn nút nào. Các trạng thái mẫu chỉ mở từ trang index qua `?preview=…`, và có nhãn "Preview" rõ ràng.
- **Bản chính thức:** công cụ preview chỉ được biên dịch khi chạy chế độ phát triển (`import.meta.env.DEV`). Bản build cho GitHub Pages không chứa chúng.

## 10. Ảnh hưởng tới tech stack

Có đăng nhập, định tuyến, đa ngôn ngữ, trạng thái đồng bộ và hàng đợi khi mất mạng, nên viết thuần HTML/JS như mockup không còn hợp lý cho bản chính thức. Đề xuất (cần bạn duyệt):

| Phần | Đề xuất | Lý do |
|---|---|---|
| Build | Vite + TypeScript | Build tĩnh cho GitHub Pages, có kiểu dữ liệu cho mô hình học tập |
| UI | React (**đã chốt**) | Hệ sinh thái lớn nhất cho auth, i18n, kiểm thử |
| Định tuyến | Hash router | Chạy ổn trên GitHub Pages |
| i18n | i18next + ICU | Hỗ trợ nhiều ngôn ngữ, số nhiều, tải theo yêu cầu |
| Backend | Supabase (Auth + Postgres + RLS + RPC) | Mục 2 |
| Kiểm thử | Vitest cho logic chấm điểm, Playwright cho giao diện, pgTAP hoặc SQL test cho RLS | Bảo mật phải được kiểm thử, không chỉ giả định |
| CI/CD | GitHub Actions: build, test rồi deploy lên Pages | Chặn deploy khi test RLS hoặc chấm điểm thất bại |

## 11. Chế độ khách (đã chốt 27/11/2026)

**Quyết định:** khách chưa đăng nhập được tra Dictionary **và chơi tất cả trò chơi**. Tiến độ của khách lưu trên trình duyệt và được chuyển vào tài khoản khi đăng ký.

**Quy tắc đề xuất**
- **Lưu dữ liệu khách:** trong `localStorage` (khóa có số phiên bản), cùng cấu trúc với bảng trên máy chủ. Mỗi câu trả lời là một sự kiện có `client_event_id`.
- **Chấm điểm cho khách:** chạy cùng logic chấm điểm, nhưng trong trình duyệt, theo múi giờ của thiết bị. Chưa có onboarding; chỉ có lựa chọn ngôn ngữ nhẹ khi mở lần đầu.
- **Khi đăng ký:** gửi toàn bộ sự kiện khách lên hàm `import_guest_events`. Hàm này **chạy lại từng sự kiện** qua đúng logic `record_answer`, theo thứ tự thời gian. Giới hạn ngày, streak và hạn ôn vì vậy được tính lại theo quy tắc máy chủ, không tin con số tính sẵn ở trình duyệt. Thành công thì xóa dữ liệu khách.
- **Khi đăng nhập vào tài khoản đã có tiến độ, mà máy đang có dữ liệu khách:** hỏi người dùng "Thêm tiến độ khách trên máy này vào tài khoản?". Đồng ý thì chạy lại sự kiện như trên; không đồng ý thì xóa dữ liệu khách. Không bao giờ âm thầm ghi đè.
- **Bảo vệ khi nhập dữ liệu:** giới hạn số sự kiện mỗi lần (ví dụ 5.000), từ chối thời điểm trong tương lai, bỏ qua `client_event_id` trùng.
- **Nhắc tạo tài khoản:** nhẹ nhàng, không chặn. Nhắc ở màn tổng kết, khi streak đạt 2 ngày, và khi lưu từ đầu tiên. Luôn nói rõ: "Tiến độ chỉ nằm trên trình duyệt này; xóa dữ liệu trình duyệt sẽ mất."
- **Khách không có:** đồng bộ nhiều thiết bị, Settings tài khoản, khôi phục khi đổi trình duyệt.

## 12. Quyết định cần bạn chốt

1. ~~Khách chưa đăng nhập dùng được gì~~ → **Đã chốt:** Dictionary và chơi thử, xem mục 11.
2. ~~Phương thức đăng nhập~~ → **Đã chốt (27/11/2026):** email + mật khẩu (có xác minh email và quên mật khẩu) và Google. Không dùng magic link.
3. ~~Framework~~ → **Đã chốt (27/11/2026): React**, cùng Vite + TypeScript như bảng ở mục 10.
4. ~~Gói Supabase~~ → **Thay bằng Firebase Spark** (miễn phí, không bị tạm dừng khi không hoạt động), xem tài liệu Firebase.
5. **Mục tiêu học mỗi ngày tính bằng gì:** XP (đề xuất, vì đã có hệ thống XP) hay số từ.
6. **Người kiểm duyệt nội dung:** ai duyệt câu ví dụ và các bản dịch ngoài tiếng Việt.
7. **Xóa tài khoản:** người dùng tự xóa toàn bộ dữ liệu (đề xuất có, hợp lý về quyền riêng tư).

## 13. Kế hoạch phát triển cập nhật

1. **Chốt kiến trúc** (tài liệu này) và thiết kế mockup.
2. **Nội dung:** chuyển glossary sang `content/`, soạn câu ví dụ nháp, kiểm duyệt.
3. **Nền tảng:** Vite + TS, design tokens, i18n EN/VI, định tuyến, motion system.
4. **Supabase:** schema, RLS, grants, hàm `record_answer`, test phân quyền.
5. **Auth và onboarding:** đăng ký, đăng nhập, quên mật khẩu, onboarding, Settings.
6. **Dictionary và Bookmarks.**
7. **Các trò chơi:** Flashcards, Multiple Choice, Matching, Typing, kết nối với `record_answer`.
8. **Progress, Summary, streak theo múi giờ.**
9. **Kiểm thử tổng thể, accessibility, hiệu năng, rồi deploy GitHub Pages.**
