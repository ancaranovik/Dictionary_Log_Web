# Kiến trúc đề xuất: Firebase Spark + GitHub Pages

*Ngày: 27/11/2026. Trạng thái: **đề xuất cuối cùng, chờ bạn duyệt**.*

**Tài liệu này thay thế phần backend Supabase** trong `2026-11-27-cloud-accounts-impact.md`. Các mục còn hiệu lực ở tài liệu kia: đa ngôn ngữ (6), câu ví dụ (7), motion và loading (8), chế độ preview (9), chế độ khách (11). Riêng phần chấm điểm, mục 6 dưới đây thay cho mục 4 cũ.

## 1. Bối cảnh và ưu tiên

Website phục vụ một môn học, có thể nhiều tuần hoặc nhiều tháng không ai dùng. Ưu tiên:
- 0 đồng, không cần thẻ thanh toán.
- Ít bảo trì, sống lâu dài dù ít người dùng.
- Có đăng nhập và đồng bộ giữa các thiết bị.
- Giữ GitHub Pages.

Chấp nhận tính Mastery, XP và streak ở trình duyệt. Không cần chống gian lận phức tạp, nhưng dữ liệu của mỗi tài khoản phải riêng tư.

**Vì sao bỏ Supabase Free:** dự án bị tạm dừng sau khoảng một tuần ít hoạt động và phải bật lại thủ công. Với kiểu sử dụng thưa thớt, sinh viên sẽ gặp lỗi đăng nhập đúng lúc quay lại học.

## 2. Giới hạn Firebase Spark đã xác minh (đọc trực tiếp trang chính thức, 27/11/2026)

| Hạng mục | Giới hạn Spark | Nhu cầu ước tính |
|---|---|---|
| Thanh toán | "No payment method needed" | Đáp ứng |
| Firestore: dữ liệu lưu trữ | 1 GiB | Mỗi người dưới 50 KB, nên 1.000 người chưa tới 50 MB |
| Firestore: lượt đọc | 50.000/ngày | Khoảng 5–10 lượt mỗi lần mở ứng dụng |
| Firestore: lượt ghi | 20.000/ngày | Khoảng 3–6 lượt mỗi phiên học (ghi gộp, mục 5) |
| Firestore: lượt xóa | 20.000/ngày | Chỉ khi xóa tài khoản |
| Firestore: băng thông | 10 GiB/tháng | Rất nhỏ (nội dung học nằm trên GitHub Pages) |
| Firestore: số cơ sở dữ liệu | 1 database miễn phí mỗi project | Cần 1 |
| Reset quota | Hằng ngày, khoảng nửa đêm giờ Thái Bình Dương | Không ảnh hưởng streak (streak theo múi giờ tài khoản) |
| Auth: người dùng hoạt động | 50.000/tháng; 3.000/ngày (Tier 1, khi không có thẻ) | Một lớp học dùng dưới 1% |
| Auth: email xác minh | 1.000/ngày | Đủ |
| Auth: email đặt lại mật khẩu | 150/ngày | Đủ |
| Auth: tạo tài khoản | 100/giờ cho mỗi địa chỉ IP | ⚠ Cả lớp đăng ký cùng lúc trên **một mạng Wi-Fi trường** có thể chạm giới hạn. Với một lớp vài chục người thì vẫn ổn. |
| Cloud Functions | **Không có trên Spark** | Vì vậy mọi logic chạy ở trình duyệt (mục 6) |
| Cloud Storage | Không có trên Spark | Không cần |

**Chưa tìm thấy chính sách nào tạm dừng hay xóa project Spark vì không hoạt động.** Đây là khác biệt quyết định so với Supabase Free. Rủi ro còn lại là chính sách chung của Google Cloud:
- Project bị khóa nếu vi phạm điều khoản.
- Project "mồ côi" bị xóa nếu mọi tài khoản owner bị xóa.
- **Biện pháp:** thêm ít nhất **2 owner** (bạn và bạn của bạn).

Google cũng ghi rằng giới hạn có thể thay đổi mà không báo trước, và gói miễn phí không có SLA. Khi vượt quota, các trang chính thức không nói rõ điều gì xảy ra, nên ứng dụng phải tự chịu lỗi (mục 5).

## 3. Kiến trúc tổng thể

```
GitHub Pages (tĩnh)                         Firebase (Spark, 0 đồng)
├─ React + Vite + TS (hash router)          ├─ Authentication: Email/Password + Google
├─ content/ (terms, translations,           │    đăng nhập Google bằng signInWithPopup
│   examples, topics, pairs) ← nguyên văn   └─ Cloud Firestore (1 database)
├─ scoring engine (TS thuần, unit test)          └─ users/{uid}/…  ← chỉ chủ tài khoản đọc/ghi
└─ local queue (khách + offline)
```

- **Nội dung học** vẫn là file tĩnh trong repo, không nằm trong Firestore. Không tốn lượt đọc, không ai sửa được từ ứng dụng.
- **Đăng nhập Google:** dùng `signInWithPopup`. Firebase khuyến nghị cách này cho ứng dụng không chạy trên Firebase Hosting, vì `signInWithRedirect` hỏng trên các trình duyệt chặn bộ nhớ bên thứ ba (Safari, Firefox, Chrome mới). Nếu popup bị chặn, hiện thông báo hướng dẫn cho phép popup. Không dùng proxy hay tự host helper, vì cả hai cần thêm hạ tầng.
- Thêm tên miền GitHub Pages (`<tên>.github.io`) vào danh sách **Authorized domains** của Firebase Auth.

## 4. Mô hình dữ liệu Firestore (tối ưu số lượt đọc/ghi)

```
users/{uid}                          ← 1 document "profile"
  displayName, uiLanguage, translationLanguage,
  timezone (IANA, tên chuẩn), timezoneChangedAt,
  dailyGoalXp, onboardedAt, schemaVersion

users/{uid}/state/learning           ← 1 document chứa toàn bộ trạng thái học
  words: { demurrage: { s: 64, st: "familiar", typed: false, due: "2026-11-29",
                        seen: <ts>, recent: [1,0,1] }, … }        (80 mục, ~8 KB)
  bookmarks: ["demurrage", …]
  xpTotal, streak: { current, best, lastActiveDate }
  activity: { "2026-11-27": 140, … }  (XP theo ngày cho heatmap, giữ khoảng 400 ngày)
  appliedEvents: { <deviceId>: <seq cuối đã áp dụng> }
  updatedAt

users/{uid}/days/{YYYY-MM-DD}        ← lịch sử học chi tiết, 1 document mỗi ngày học
  xp, sessions, answers,
  wordDaily: { demurrage: { plus: 14, minus: 0 } },   ← giới hạn ±20/ngày
  events: [ { id, term, game, result, delta, xp, at }, … ]
```

**Vì sao gom vào ít document:**
- Mở ứng dụng chỉ cần đọc 2 document (profile và learning) và document của hôm nay.
- 80 từ ở dạng 80 document riêng sẽ tốn 80 lượt đọc mỗi lần mở.
- Document Firestore tối đa 1 MiB. Trạng thái 80 từ chỉ khoảng 8 KB, nên còn chỗ để mở rộng lên vài nghìn từ.

## 5. Ghi dữ liệu, đồng bộ và offline

1. Mỗi câu trả lời tạo một **sự kiện** `{ id, deviceId, seq, term, game, result, at }`, lưu ngay vào hàng đợi trên trình duyệt (IndexedDB).
2. Giao diện cập nhật **ngay lập tức** bằng scoring engine chạy cục bộ.
3. **Đẩy lên Firestore theo lô:** khi kết thúc phiên, khi ẩn tab hoặc đóng trang, và cứ 10 câu một lần. Mỗi lần đẩy là một **transaction**:
   - đọc `learning` + `days/{hôm nay}`;
   - **áp lại** các sự kiện có `seq` lớn hơn `appliedEvents[deviceId]`;
   - ghi lại hai document đó.
4. **Hai thiết bị cùng học:** transaction đọc trạng thái mới nhất rồi mới áp sự kiện, nên không mất dữ liệu và không vượt giới hạn ngày. Nếu xung đột, Firestore tự chạy lại transaction.
5. **Mất mạng hoặc hết quota:** sự kiện nằm chờ trong hàng đợi và tự gửi lại sau. Không mất câu trả lời; giao diện chỉ hiện "Đang chờ đồng bộ".
6. **Khách:** dùng đúng hàng đợi này nhưng không đẩy lên đâu cả. Khi đăng ký, toàn bộ sự kiện khách được áp vào tài khoản bằng cùng transaction. Khi đăng nhập vào tài khoản đã có dữ liệu, hỏi trước khi gộp, như đã chốt.

Ước tính: khoảng 2–4 lượt ghi mỗi phiên, so với hạn mức 20.000 lượt mỗi ngày.

## 6. Chấm điểm phía trình duyệt

- **Scoring engine** là một module TypeScript thuần, không phụ thuộc giao diện. Nó đọc `scoring.config.ts` (file cấu hình trung tâm đã thống nhất) và có unit test cho mọi luật: điểm theo trò, giới hạn ±20/ngày, điều kiện Typing để lên Mastered, hạn ôn 1/3/7 ngày, luyện sớm không dời hạn, streak.
- **"Ngày học"** tính bằng `Intl` theo **múi giờ của tài khoản**, không phải múi giờ thiết bị. Các quy tắc đổi múi giờ, qua nửa đêm và nhiều thiết bị giữ nguyên như tài liệu trước, chỉ đổi nơi tính từ máy chủ sang trình duyệt.
- **Đánh đổi chấp nhận được:** người dùng sửa giờ máy hoặc sửa dữ liệu thì chỉ ảnh hưởng chính tài khoản của họ. Không có bảng xếp hạng nên không ảnh hưởng ai khác.

## 7. Bảo mật: Firestore Security Rules

```
rules_version = '2';
service cloud.firestore {
  match /databases/{db}/documents {
    // Chỉ chủ tài khoản đã đăng nhập mới đọc/ghi được dữ liệu của mình
    function isOwner(uid) { return request.auth != null && request.auth.uid == uid; }

    match /users/{uid} {
      allow read, delete: if isOwner(uid);
      allow create, update: if isOwner(uid) && validProfile();
      match /state/learning {
        allow read, delete: if isOwner(uid);
        allow write: if isOwner(uid) && request.resource.data.keys().hasOnly([...]) && …;
      }
      match /days/{day} {
        allow read, delete: if isOwner(uid);
        allow write: if isOwner(uid) && day.matches('^\\d{4}-\\d{2}-\\d{2}$') && …;
      }
    }
    // Mọi đường dẫn khác: mặc định từ chối
  }
}
```

**Kiểm tra hình dạng dữ liệu** (`validProfile` và các điều kiện tương tự):
- Chỉ cho các trường đã biết, đúng kiểu, độ dài chuỗi có giới hạn.
- `timezone` là chuỗi dạng `Khu_vực/Thành_phố`.
- Chỉ đổi `timezone` khi lần đổi trước cách quá 24 giờ, dựa vào `timezoneChangedAt == request.time`. Quy tắc "đổi tối đa một lần mỗi 24 giờ" vì vậy được thực thi ngay trên máy chủ, không cần Cloud Functions.

**Các biện pháp khác**
- **API key** của Firebase web được phép công khai; bảo mật nằm ở Rules. Tuy vậy vẫn **giới hạn key theo HTTP referrer**, chỉ cho tên miền GitHub Pages và `localhost`, trong Google Cloud Console.
- **Không bao giờ** dùng chế độ "test mode" (Rules mở cho mọi người). Repo chứa `firestore.rules` và deploy bằng Firebase CLI.
- **Kiểm thử Rules** bằng Firebase Emulator Suite (miễn phí, chạy trên máy) với `@firebase/rules-unit-testing`. Kiểm tra rằng người A không đọc hay ghi được dữ liệu người B, khách không đọc được gì, và dữ liệu sai hình dạng bị từ chối. Chạy trong GitHub Actions trước mỗi lần deploy.
- **Email xác minh:** bắt buộc với tài khoản email + mật khẩu trước khi bật đồng bộ. Rules kiểm tra `request.auth.token.email_verified == true` hoặc nhà cung cấp là Google.
- **Xóa tài khoản** (không có Cloud Functions):
  - Trình duyệt xóa `days/*`, `state/learning` và `users/{uid}`, rồi gọi `user.delete()`.
  - Firebase yêu cầu đăng nhập gần đây cho bước cuối, nên hiển thị bước nhập lại mật khẩu hoặc đăng nhập lại Google.
  - Nếu bị gián đoạn giữa chừng, lần đăng nhập sau phát hiện và hoàn tất việc xóa.
- **App Check:** không bật ở bản đầu cho đơn giản. Ghi nhận là tùy chọn nếu sau này bị spam.

## 8. Bảo trì dài hạn

**Việc cần làm định kỳ: gần như không.** Không có máy chủ, không có database phải bật lại, không có chứng chỉ phải gia hạn.

**Việc nên làm**
- 2 owner cho project Firebase.
- Bật thông báo email của Firebase để biết khi Google đổi chính sách.
- Mở ứng dụng thử khoảng mỗi học kỳ.
- Dependabot cho thư viện; CI build và test tự động.

**Kế hoạch thoát:**
- Toàn bộ dữ liệu người học có thể xuất ra JSON.
- Nút "Tải dữ liệu của tôi" trong Settings cũng giúp người dùng tự giữ bản sao.

## 9. So sánh nhanh

| Tiêu chí | Supabase Free | **Firebase Spark** |
|---|---|---|
| Tạm dừng khi không hoạt động | Có, khoảng 7 ngày, phải bật tay | **Không thấy chính sách như vậy** |
| Thẻ thanh toán | Không | **Không** |
| Logic phía máy chủ | Có (SQL function) | Không có Functions, nên tính ở trình duyệt (đã chấp nhận) |
| Phân quyền | RLS (SQL) | Security Rules |
| Truy vấn thống kê | Mạnh (SQL) | Hạn chế, nên lưu sẵn số liệu tổng hợp |
| Offline | Tự làm | SDK hỗ trợ cache, cộng hàng đợi sự kiện |
| Phù hợp kiểu dùng thưa thớt | Kém | **Tốt** |

**Kết luận:** chọn **Firebase Authentication + Cloud Firestore trên Spark plan**, frontend React trên GitHub Pages.

## 10. Thay đổi so với kế hoạch trước

**Bỏ:** Supabase, hàm `record_answer` phía máy chủ, kiểm thử RLS bằng SQL.

**Thêm**
- Scoring engine phía trình duyệt, có unit test đầy đủ.
- Hàng đợi sự kiện và transaction đồng bộ.
- Security Rules cùng bộ test trên Emulator.
- Đăng nhập Google bằng popup.
- Nút xuất dữ liệu.

**Kế hoạch phát triển (cập nhật)**
1. Chốt kiến trúc này.
2. Nội dung: chuyển glossary sang `content/`, soạn và duyệt câu ví dụ.
3. Nền tảng: Vite + TS + React, tokens, i18n EN/VI, router, motion.
4. Scoring engine và hàng đợi sự kiện (chạy được ở chế độ khách, chưa cần đăng nhập).
5. Firebase: project, Auth, Rules, test trên Emulator, đồng bộ.
6. Auth, onboarding, Settings (gồm xuất và xóa dữ liệu).
7. Dictionary và các trò chơi.
8. Progress, Summary.
9. Kiểm thử tổng thể, rồi deploy GitHub Pages qua GitHub Actions.
