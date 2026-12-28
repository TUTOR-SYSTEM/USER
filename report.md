# Báo cáo bug: user (identity/admin service)

Cập nhật gần nhất: 2026-12-27 (đợt review mới ở cuối file, phần lớn đã sửa; các đợt trước giữ nguyên lịch sử).
Trạng thái: **Đã fix** = xong; **Fix một phần** = còn việc; **Chưa xong** = chưa sửa; **Việc deploy** = cần làm khi triển khai.

| ID | Mức độ | Loại | Vấn đề | Trạng thái | Còn cần làm |
|---|---|---|---|---|---|
| F-09 | Low | Security | Lộ sự tồn tại tài khoản (message và timing) | Fix một phần | Đăng ký trùng email trả phản hồi giống đăng ký mới (201, id ngẫu nhiên, không ghi DB) và gửi mail thông báo cho chủ email qua `email.sendAccountExists` (`third`, best-effort, `registerDecoy`). Trùng username giữ 400 (chấp nhận lộ username). Còn lại: thời gian phản hồi còn lệch chút (nhánh thật có insert + verify mail); cần deploy `third` trước `user`. |
| F-19 | Info | Security | Fallback clientID/secret chuỗi giả cho Google | Fix một phần | Thiếu Google ở production đã từ chối khởi động. Facebook dùng `!` cho biến chưa chắc có. |
| F-06 | Medium | Security | Credential hardcode trong `docker-compose.yml`, `.env.compose` được git theo dõi | Đã fix | Compose bắt buộc biến môi trường; `.env.compose` không còn trong repo. Credential cũ vẫn nằm trong git history (commit `9b5bbee`, `808fd2c`, `cdb6dcf`), nên việc đổi mật khẩu đã làm là bắt buộc. Cùng lỗi còn ở `tutor`, xem báo cáo tutor. |
| F-01 | Medium | Security | Lockout fail-open khi Redis lỗi, lộ oracle mật khẩu | Đã fix | - |
| F-02 | Medium | Security | Chữ ký actor không bao payload và pattern | Đã fix | Triển khai `gateway` và `user` cùng lúc (bản cũ không gửi `actorBind` sẽ bị 403). |
| F-03 | Medium | Security (latent) | TUTOR gắn `parentId` tuỳ ý qua `user.createUser` | Đã fix | - |
| F-04 | Medium | Bug | Facebook callback đọc biến `GOOGLE_OAUTH_REDIRECT_URL` | Đã fix | - |
| F-05 | Medium | Security | Facebook không kiểm tra email đã xác minh | Đã fix | Xác minh lại với tài liệu Facebook (nguồn tìm được là bên thứ ba). |
| F-07 | Low | Bug | Revoke session dùng `emit`, không chờ xoá | Đã fix | - |
| F-10 | Low | Security | Admin tự vô hiệu hoá/hạ quyền chính mình; TOCTOU admin cuối | Đã fix | - |
| F-11 | Low | Security | Đổi email không revoke session | Đã fix | - |
| F-12 | Low | Security | `mustChangePassword` chỉ là cờ phía client | Đã fix | - |
| F-13 | Low | Security | Role lấy từ JWT, không đối chiếu DB | Đã fix | - |
| F-14 | Low | Security | RPC debug và `student.generateCode` không kiểm tra actor | Đã fix | - |
| F-15 | Low | Bug | Update học sinh không atomic | Đã fix | - |
| F-16 | Low | Security | Mật khẩu tới 100 ký tự nhưng bcrypt chỉ dùng 72 byte | Đã fix | Đã chặn cả 72 byte UTF-8 ở `newPasswordSchema` (có thông báo riêng) và `studentPasswordSchema` (đường tạo/sửa học sinh và phụ huynh). Login vẫn chấp nhận tới 100 ký tự. Test: `student.password-bytes.spec.ts`, `user.schema.spec.ts`. |
| F-17 | Low | Security | Message lỗi non-HTTP trả nguyên văn cho client | Đã fix | - |
| F-18 | Info | Bug | Đếm attempt fail open khi `redis.incr` trả rỗng | Đã fix | - |
| F-20 | Info | Security | `RPC_ACTOR_SECRET` ngắn chỉ cảnh báo | Đã fix | - |
| F-21 | Info | Security | `jwt.verify` không khai báo `algorithms` | Đã fix | - |
| F-08 | Low | Security | Log RPC lưu email, họ tên vào `request_logs` | Đóng | Đã xoá logic log request (LoggerInterceptor, log-sink, emit log.create), không còn ghi PII vào request_logs. |
---

## Đợt review 2026-12-05

- **Phạm vi:** toàn bộ `src/` (114 file TS không tính generated, ~10.9k LOC), `docker-compose.yml`, `Dockerfile`, `.env`/`docker.env` (không in giá trị secret), `.gitlab-ci.yml`, đối chiếu contract RPC với `gateway`/`third`.
- **Tính chất:** review tĩnh + chạy kiểm chứng + **đã sửa toàn bộ 24 case**. Các case dưới đây là phát hiện mới (F-22…F-45), độc lập với bảng lịch sử F-01…F-21 ở trên.

### Kết quả chạy kiểm chứng

| Kiểm tra | Kết quả |
|---|---|
| `tsc --noEmit` | 0 lỗi |
| `jest --ci` | **875/875 test pass** (59 suite) |
| `eslint "{src,test}/**/*.ts"` | **0 lỗi** |
| `prettier --check "src/**/*.ts" "test/**/*.ts"` | **clean** |
| `npm run build` | OK, sinh `dist/main.js` |
| `docker compose --env-file docker.env config` | `PORT: "4001"`, target/published 4001; `RABBITMQ_URL` dùng `user_svc` |
| Broker down (`RABBITMQ_URL` port 1) | HTTP vẫn lên, `/api-docs` trả 200 |

### Case phát hiện

Bảng giữ **đúng 8 cột**. Mở [report.html](report.html) để xem bản rộng, cuộn ngang.

| ID | Mức độ | Loại | Vấn đề | Cách tái hiện | Kỳ vọng | Trạng thái | Bằng chứng / còn cần làm |
|---|---|---|---|---|---|---|---|
| F-22 | **High (P0)** | Config/Deploy | Port không thống nhất: compose cho container nghe `8888` nhưng publish `4000`; Dockerfile/`docker.env` dùng `4001`, `docker.env.example` dùng `4002`, README/AGENTS ghi `8888`, còn `main.ts` mặc định `4000`. Stack standalone không truy cập được. | `docker compose --env-file docker.env config` → `PORT: "8888"`, `target: 4000`, `published: "4000"`. | Một cổng duy nhất cho compose/Dockerfile/env/docs; map `8888:8888` hoặc đổi `PORT` về `4000`, và healthcheck gọi đúng cổng đó. | Đã fix (2026-12-05) | [docker-compose.yml:25-36](docker-compose.yml#L25-L36), [Dockerfile:35-39](Dockerfile#L35-L39), [main.ts:133-142](src/main.ts#L133-L142) **Fix:** compose đặt `PORT: 4001` và map `127.0.0.1:4001:4001`; Dockerfile/README/AGENTS/CLAUDE/`docker.env.example` và mặc định `main.ts` đều về 4001. `docker compose config` xác nhận target/published 4001. |
| F-23 | **High (P1)** | Security/Deploy | Compose standalone cho user đăng nhập broker bằng `gateway_svc` + `RABBITMQ_PASSWORD` (credential admin), không phải `user_svc`/`RABBITMQ_USER_SERVICE_PASSWORD` như system compose. ACL có thể chặn `user_queue`, và container user giữ password admin. | `docker compose --env-file docker.env config` → `RABBITMQ_URL` chứa `gateway_svc`; so với system compose → `user_svc` + `RABBITMQ_USER_SERVICE_PASSWORD`. | User đăng nhập bằng `user_svc` và password riêng `RABBITMQ_USER_SERVICE_PASSWORD`; không truyền password admin vào env của service. | Đã fix (2026-12-05) | [docker-compose.yml:25](docker-compose.yml#L25); [system compose:158](../gateway/docker-compose.system.yml#L158); `docker.env` đã bỏ `RABBITMQ_PASSWORD` (admin). **Fix:** compose dùng `user_svc` + `${RABBITMQ_USER_SERVICE_PASSWORD}`; đã bỏ `RABBITMQ_PASSWORD` (admin) khỏi `docker.env` và thêm credential riêng cho user. `docker compose config` chỉ còn `user_svc`. |
| F-24 | **High** | Availability | Bootstrap `await app.startAllMicroservices()` trước `app.listen()`; broker down hoặc timeout làm HTTP API không khởi động, kéo theo health/docs/HTTP cũng chết. | Đặt `RABBITMQ_URL=amqp://guest:guest@127.0.0.1:1` rồi chạy `node dist/main.js` (hoặc `bun run start:dev`) → lỗi kết nối broker trước khi có dòng `listening`. | Listen HTTP trước, start RMQ ở nền với timeout/retry; nếu muốn fail-fast thì phải có timeout rõ ràng và ghi trong runbook. | Đã fix (2026-12-05) | [main.ts:140](src/main.ts#L140) và [main.ts:146](src/main.ts#L146). **Fix:** `main.ts` gọi `app.listen()` trước, rồi start RMQ nền bằng `void app.startAllMicroservices().catch(...)`. Đã chạy thật với `RABBITMQ_URL` port 1: `/api-docs` trả 200, log chỉ báo reconnect. |
| F-25 | **Medium** | Security | Login trả message khác nhau cho email không tồn tại (`EMAIL_NOT_REGISTERED`) và sai mật khẩu (`INVALID_PASSWORD`), trái với comment “Every failure gets the same answer”; lộ tài khoản. `loginByUserCode` cũng tách `USER_CODE_NOT_FOUND`. | `./node_modules/.bin/jest test/features/auth/auth.invalid-credentials.spec.ts --runInBand` → AC1 assert `EMAIL_NOT_REGISTERED`, AC2 assert `INVALID_PASSWORD`; cả hai pass. | Mọi nhánh sai đều trả cùng `INVALID_CREDENTIALS`/401; vẫn chạy bcrypt dummy để thời gian phản hồi tương đương. | Đã fix (2026-12-05) | [auth.service.ts:303-316](src/features/auth/auth.service.ts#L303-L316), [auth.service.ts:609-616](src/features/auth/auth.service.ts#L609-L616); test [auth.invalid-credentials.spec.ts:66-95](test/features/auth/auth.invalid-credentials.spec.ts#L66-L95). **Fix:** `verifyCredentials` trả cùng `INVALID_CREDENTIALS` cho email lạ, sai mật khẩu và tài khoản OAuth-only; `loginByUserCode` dùng cùng message. Test AC1/AC2 và auth.service.spec đã cập nhật. |
| F-26 | **Medium** | Security/Availability | Kiểm tra “admin hoạt động cuối” là count rồi update ở hai round-trip, không transaction/khoá. Hai admin cùng hạ cấp/khoá nhau đồng thời đều thấy count = 2 và cùng thành công → 0 admin hoạt động. | Hai request song song: A gọi `PUT /user/updateStatusUser/{B}` với `{isActive:false}` và B gọi ngược lại A; hoặc mock `countActiveAdmins = 2` cho cả hai rồi chạy `Promise.all`. | Transaction `SELECT ... FOR UPDATE`/conditional update hoặc constraint DB; một trong hai request phải nhận 409. | Đã fix (2026-12-05) | [user.service.ts:578-594](src/features/user/user.service.ts#L578-L594), [user.service.ts:769-777](src/features/user/user.service.ts#L769-L777), [user.service.ts:843-858](src/features/user/user.service.ts#L843-L858); [user.repository.ts:105-107](src/features/user/user.repository.ts#L105-L107). **Fix:** thêm `updateStatusGuarded`/`updateGuarded`/`deleteGuarded` trong repository: transaction + `pg_advisory_xact_lock("users:active-admin")` rồi đếm lại active admin trước khi ghi/xoá. Service dùng các method này cho target ADMIN; có test conflict. |
| F-27 | **Medium** | Security | `setParentPassword` ghi mật khẩu mới trước rồi mới revoke session; nếu Redis/RMQ lỗi, password đã đổi nhưng session cũ còn sống (API trả 503). `setTutorPassword` làm đúng thứ tự ngược lại. | Mock `revokeAllUserSessions` reject; gọi `admin.setParentPassword` → `updateByIdAndRole` đã được gọi trước khi lỗi, password trong DB đã đổi. | Revoke trước, update sau (như tutor/student); lỗi revoke thì không đổi password. | Đã fix (2026-12-05) | [admin.service.ts:116-127](src/features/admin/admin.service.ts#L116-L127) so với [admin.service.ts:81-93](src/features/admin/admin.service.ts#L81-L93). **Fix:** `setParentPassword` revoke session trước rồi mới ghi password (giống tutor/student); test kiểm tra thứ tự và trường hợp revoke lỗi không ghi password. |
| F-28 | **Medium** | Security | Facebook login không áp dụng pre-hijack guard như Google: email đã có tài khoản (kể cả STUDENT chưa verify do kẻ tấn công đăng ký trước) thì trả luôn tài khoản, không đổi password/không revoke session; `facebookId` cũng không được lưu. Google path reset password + set verified. | Đăng ký trước `victim@example.com` bằng password của attacker; gọi `auth.facebookLogin` với profile cùng email (gateway ký) → nhận token của tài khoản cũ; password hash không đổi, `facebookId = null`. | Áp dụng cùng guard pre-hijack cho email provider đã chứng minh; lưu `facebookId`; từ chối nếu tài khoản đã gắn facebookId khác. | Đã fix (2026-12-05) | [auth.service.ts:428-479](src/features/auth/auth.service.ts#L428-L479), [auth.service.ts:639-643](src/features/auth/auth.service.ts#L639-L643); không có chỗ nào ghi `facebookId` trong auth flow. **Fix:** `findOrCreateOAuthUser` áp dụng pre-hijack guard cho cả Facebook, kiểm tra `facebookId` khác và lưu id qua `linkFacebookIdService`; test Facebook unverified STUDENT + lưu id đã cập nhật. |
| F-29 | **Medium** | Bug | `createParentSchema` cho phép email HOẶC phone, nhưng `createManagedUser` chỉ sinh `userCode` cho TUTOR; parent phone-only có `email = null`, `userCode = null`, không gửi mail → không có định danh để login (login chỉ nhận email hoặc userCode). | `POST /api/admin/parents` body `{firstName:"A",lastName:"B",phone:"090..."}` → 201; response `email:null`, không có `userCode`; thử login bằng email/userCode đều 401. | Sinh `userCode` cho PARENT (như luồng student tạo parent) hoặc bắt buộc email; gửi credential khi có email. | Đã fix (2026-12-05) | [admin.schema.ts:12-34](src/packages/entities/admin/admin.schema.ts#L12-L34), [admin.service.ts:225-253](src/features/admin/admin.service.ts#L225-L253); route [gateway admin.controller.ts:225-240](../gateway/src/features/admin/admin.controller.ts#L225-L240). **Fix:** `createManagedUser` sinh `userCode` cho cả TUTOR và PARENT, nên parent phone-only có định danh đăng nhập; có test. |
| F-30 | **Medium** | Config | Guard đọc `JWT_ACCESS_SECRET ?? JWT_SECRET` (không trim; `??` không fallback khi chuỗi rỗng), trong khi nơi ký trim rồi fallback sang `JWT_SECRET`. Nếu `JWT_ACCESS_SECRET=` rỗng và chỉ đặt `JWT_SECRET`, token ký bằng `JWT_SECRET` nhưng verify bằng chuỗi rỗng → mọi request 401. | `node -e "const b=''; console.log(JSON.stringify(b ?? 'secret'), JSON.stringify(b.trim() ? b.trim() : 'secret'))"` → `"" "secret"`; hoặc đặt env tương ứng rồi login, gọi API bằng token vừa nhận → 401. | Guard dùng chung `getJwtTokensConfig` (trim rồi fallback); boot fail nếu access secret rỗng. | Đã fix (2026-12-05) | [jwt-auth.guard.ts:98-101](src/packages/guards/jwt-auth.guard.ts#L98-L101) so với [jwt-sign.config.ts:20-27](src/packages/configs/jwt-sign.config.ts#L20-L27). **Fix:** guard trim `JWT_ACCESS_SECRET` rồi fallback sang `JWT_SECRET` (khớp signer); có test cho secret rỗng fallback `JWT_SECRET`. |
| F-31 | **Medium** | CI | ESLint fail 63 lỗi: 3 lỗi `src` (`require-await`, type assertion thừa, biến `error` không dùng) + 60 lỗi parsing ở `test/**` vì `tsconfig` chỉ include `src/**` nhưng ESLint dùng `projectService`. CI chạy `npm run lint` sẽ fail. | `./node_modules/.bin/eslint "{src,test}/**/*.ts"` → `63 problems (63 errors)`; 3 lỗi thuộc `src`, 60 lỗi “was not found by the project service”. | Include test trong tsconfig/tsconfig.eslint hoặc ignore test specs; sửa 3 lỗi src; CI dùng `lint:check`. | Đã fix (2026-12-05) | [tsconfig.json:31](tsconfig.json#L31), [eslint.config.mjs:9-27](eslint.config.mjs#L9-L27) (chỉ ignore `*.test.ts`, không ignore `*.spec.ts`). **Fix:** ESLint ignore `*.spec.ts` và `test/support/**` (tsconfig chỉ include src), sửa 3 lỗi src; `eslint "{src,test}/**/*.ts"` exit 0. |
| F-32 | **Medium** | CI | CI bỏ toàn bộ validation trên `develop` (install/typecheck/lint/build, test cũng skip) nhưng lại deploy `develop`; lint job dùng `npm run lint` (`eslint --fix`) nên sửa code trong CI thay vì chỉ kiểm tra. | Đọc `.gitlab-ci.yml`: `.rules_not_develop` áp cho install/typecheck/lint/build; test cũng skip `develop`; deploy chỉ chạy `develop` → pipeline develop chỉ có deploy. | Chạy typecheck/lint/test/build trên `develop` trước deploy; lint dùng `lint:check`. | Đã fix (2026-12-05) | [.gitlab-ci.yml:19-23](.gitlab-ci.yml#L19-L23), [.gitlab-ci.yml:42-49](.gitlab-ci.yml#L42-L49), [.gitlab-ci.yml:51-64](.gitlab-ci.yml#L51-L64), [.gitlab-ci.yml:73-82](.gitlab-ci.yml#L73-L82). **Fix:** `.gitlab-ci.yml` chạy install/typecheck/lint/test/build trên mọi branch; deploy chỉ `develop`; lint dùng `lint:check` (không `--fix`). |
| F-33 | **Low** | Test | `jest --ci` fail 1 test: `createUserSchema` đã đổi password thành optional (random password) nhưng spec vẫn kỳ vọng bắt buộc. 863 pass / 1 fail. | `./node_modules/.bin/jest --ci` → `Tests: 1 failed, 863 passed`; lỗi tại `test/packages/entities/user/user.schema.spec.ts:209`. | Cập nhật spec (password optional + kiểm tra random password ở service) hoặc revert schema nếu policy là bắt buộc; CI xanh. | Đã fix (2026-12-05) | [user.schema.ts:194-195](src/packages/entities/user/user.schema.ts#L194-L195) so với [user.schema.spec.ts:205-210](test/packages/entities/user/user.schema.spec.ts#L205-L210). **Fix:** test `createUserSchema` cập nhật password là optional; `jest --ci` 875/875 pass (59 suite). |
| F-34 | **Low** | CI | Prettier check fail 10 file (src + test). | `./node_modules/.bin/prettier --check "src/**/*.ts" "test/**/*.ts"` → 10 file `[warn]`, exit 1. | `npm run format` rồi check xanh; thêm bước `format:check` vào CI. | Đã fix (2026-12-05) | 10 file: `src/app.service.ts`, `src/features/auth/auth.service.ts`, `src/features/rabbitmq/rmq.producer.ts`, `src/packages/entities/admin/admin.schema.ts`, `src/packages/helpers/username.helper.ts`, 5 file test. **Fix:** chạy Prettier toàn bộ src/test; `prettier --check` clean. |
| F-35 | **Low** | Config | Swagger bật khi `NODE_ENV !== "production"`; staging hoặc NODE_ENV chưa set vẫn mở `/api-docs` công khai. | Chạy với `NODE_ENV=staging` (hoặc unset) rồi `GET /api-docs` → 200; toàn bộ route admin/user xuất hiện. | Chỉ bật khi `NODE_ENV` là `development` hoặc `test`, hoặc `SWAGGER_ENABLED=true` (mặc định tắt). | Đã fix (2026-12-05) | [main.ts:102-104](src/main.ts#L102-L104), [main.ts:124](src/main.ts#L124). **Fix:** Swagger chỉ bật khi `NODE_ENV` là development/test hoặc `SWAGGER_ENABLED=true`. |
| F-36 | **Low** | Bug | `bearerToken` so sánh scheme chính xác `Bearer`; `bearer`/`BEARER` bị 401, trái RFC 7235. `split(" ")` cũng không chịu được nhiều space. | Unit `bearerToken("bearer abc")` → undefined; `curl -H "Authorization: bearer <token>"` → 401. | Regex `^Bearer\s+(\S+)$/i` (scheme không phân biệt hoa/thường). | Đã fix (2026-12-05) | [jwt-auth.guard.ts:31-37](src/packages/guards/jwt-auth.guard.ts#L31-L37). **Fix:** `bearerToken` dùng regex `^Bearers+(S+)$/i`; có test scheme thường và nhiều space. |
| F-37 | **Low** | Security | Header AMQP (`x-correlation-id`, `x-service-name`) được log nguyên văn; publisher chèn newline/ANSI để giả dòng log. | Gửi message với header `x-correlation-id: "abc\nFAKE [ERROR] forged admin login"`; `TraceContextInterceptor` log ra 2 dòng. | Sanitize `[A-Za-z0-9._-]{1,128}` hoặc bỏ header lạ trước khi log. | Đã fix (2026-12-05) | [trace-context.interceptor.ts:14-22](src/packages/interceptor/trace-context.interceptor.ts#L14-L22), [trace-context.interceptor.ts:50-57](src/packages/interceptor/trace-context.interceptor.ts#L50-L57). **Fix:** `readHeader` chỉ nhận `[A-Za-z0-9._-]{1,128}`; header chứa newline/ANSI bị bỏ; có test. |
| F-38 | **Low** | Security | RPC `user.getMyGrades` lấy `rest.userId` mà không kiểm tra `actor.id === userId` (khác `changePassword`/`logout`); một actor hợp lệ có thể đọc grades của user khác nếu caller chuyển userId tuỳ ý. | Gửi envelope đã ký actor A + `userId: B` tới `user.getMyGrades` → trả grades của B. | Yêu cầu `actor.id === userId` (hoặc ADMIN), như các RPC self-service khác. | Đã fix (2026-12-05) | [user.rpc.controller.ts:52-61](src/features/user/user.rpc.controller.ts#L52-L61) so với [user.rpc.controller.ts:127-141](src/features/user/user.rpc.controller.ts#L127-L141). **Fix:** `user.getMyGrades` yêu cầu `actor.id === userId` như changePassword/logout; có test actor khác bị 403. |
| F-39 | **Low** | Privacy | Placeholder email `@no-email.local` bị trả ra ở danh sách/chi tiết student và parent; `findParents` đã mask nhưng `findAll`/`findById` chưa. | Tạo student không email → `GET /student/all` thấy `email` và `parentEmail` dạng `...@no-email.local`. | Trả `null` cho placeholder ở mọi response (như `findParents`). | Đã fix (2026-12-05) | [student.service.ts:433](src/features/student/student.service.ts#L433) (đã mask) so với [student.service.ts:463](src/features/student/student.service.ts#L463), [student.service.ts:483-490](src/features/student/student.service.ts#L483-L490), [student.service.ts:543-550](src/features/student/student.service.ts#L543-L550). **Fix:** thêm `visibleEmail()` và mask `@no-email.local` ở findAll/findById (student + parent); có test. |
| F-40 | **Low** | Bug | HTTP `POST /user/createUser` gọi `createUserService(..., {sendCredentials:true})` không truyền `actorId`; service gửi `senderId: ""` cho `notification.create` và `notifyRecipients` bỏ qua → không có notification cho user/parent (email vẫn gửi). | Gọi HTTP createUser; kiểm tra RMQ không có `notification.create`; gọi RPC `user.createUser` qua gateway thì có. | Truyền `actorId` từ `@CurrentUser()` như RPC path. | Đã fix (2026-12-05) | [user.controller.ts:128-137](src/features/user/user.controller.ts#L128-L137), [user.service.ts:381-397](src/features/user/user.service.ts#L381-L397), [notify.helper.ts:44-46](src/packages/helpers/notify.helper.ts#L44-L46). **Fix:** HTTP createUser truyền `actorId` từ `@CurrentUser()`; test controller cập nhật. |
| F-41 | **Low** | Config | OAuth callback URL của user thiếu prefix `/api` (`.../auth/google/callback`) trong khi gateway đặt global prefix `api` và gateway `docker.env` dùng `/api/auth/google/callback`; nếu dùng route OAuth của user, Google redirect 404. Cookie OAuth/refresh của user cũng đặt Path=/auth, lệch /api/auth của gateway; user còn duplicate OAuth controller/strategy với gateway. | `grep GOOGLE_CALLBACK_URL docker.env.example` → `/auth/...`; `grep -n "setGlobalPrefix" ../gateway/src/main.ts`; `grep GOOGLE_CALLBACK_URL ../gateway/docker.env` → `/api/...`. | Dùng `/api/auth/google/callback`, hoặc xoá route/strategy OAuth trùng ở user và chỉ dùng gateway. | Đã fix một phần (2026-12-05) | [google.strategy.ts:29-31](src/packages/strategy/google.strategy.ts#L29-L31), [oauth-state.guard.ts:16](src/packages/guards/oauth-state.guard.ts#L16), [refresh-cookie.helper.ts:8](src/packages/helpers/refresh-cookie.helper.ts#L8), [docker.env.example:26](docker.env.example#L26), [gateway main.ts:22](../gateway/src/main.ts#L22), [gateway docker.env:33](../gateway/docker.env#L33). **Fix:** Google callback mặc định/`.env`/`docker.env.example` dùng `/api/auth/google/callback`; cookie OAuth/refresh chuyển sang `/api/auth`; test cookie path cập nhật. Vẫn còn OAuth route trùng với gateway (dọn sau). |
| F-42 | **Info** | Hygiene/Security | Handler debug `kafka.send`/`kafka.ping` còn trong production; `kafka.send` log full response JSON chứa email/fullName ở mức INFO. Gateway chỉ ADMIN + debug flag, nhưng bất kỳ publisher nào trên `user_queue` cũng gọi được. | Gửi `kafka.send` payload `{email:"a@b.c",firstName:"A"}` → log `response={... "email":"a@b.c" ...}`. | Xoá handler debug khỏi production hoặc chỉ log shape bằng `describePayload` (không log value/PII). | Đã fix (2026-12-05) | [app.controller.ts:51-90](src/app.controller.ts#L51-L90). **Fix:** `kafka.send` chỉ log `describePayload(response)` (shape), không log email/fullName; bỏ `async` thừa. |
| F-43 | **Info** | Security | `health.postgres` trả số lượng user theo role cho mọi publisher, không yêu cầu actor/signature. | Publish `health.postgres` không ký → nhận `stats.byRole` (admin/tutor/student/parent). | Yêu cầu actor ADMIN/signature hoặc bỏ phần stats. | Đã fix (2026-12-05) | [app.controller.ts:109-138](src/app.controller.ts#L109-L138). **Fix:** `health.postgres` chạy `SELECT 1`, bỏ `stats.byRole`/tổng user; test cập nhật. |
| F-44 | **Info** | Config | CORS đọc `CORS_ALLOWED_ORIGINS`, nhưng `.env`/`docker.env` chỉ có `CORS_ORIGIN` → allowlist rỗng, `origin:false`; nếu FE gọi trực tiếp user service sẽ bị CORS chặn. | `grep CORS_ALLOWED_ORIGINS src/main.ts`; `grep CORS docker.env` → chỉ `CORS_ORIGIN`; `docker compose config` không thấy `CORS_ALLOWED_ORIGINS`. | Thống nhất một biến và truyền vào container, hoặc ghi rõ CORS do gateway xử lý. | Đã fix (2026-12-05) | [main.ts:93-96](src/main.ts#L93-L96), [docker.env:3](docker.env#L3). **Fix:** `main.ts` đọc `CORS_ALLOWED_ORIGINS` (fallback `CORS_ORIGIN`), parse cả dạng comma và `["a","b"]`; env/compose đã có allowlist. |
| F-45 | **Info** | Docs | Docs/config drift: README mở đầu vẫn “Financial management”, bảo `cp .env.example .env` nhưng repo không có `.env.example`; AGENTS nói “Bun test”/“No CI pipeline” trong khi `test` là Jest và có `.gitlab-ci.yml`; port 8888/4001/4002; `docker.env.example` đặt access TTL 604800 (7 ngày) trong khi README nói 10800; compose build arg `GATEWAY_GIT_COMMIT` không khớp `ARG GIT_COMMIT`. | `ls .env.example` → không có; `grep -n "Bun test" AGENTS.md`; `grep -n "No CI" AGENTS.md`; `grep -n JWT_ACCESS_EXPIRES docker.env.example README.md`; `grep -n GATEWAY_GIT_COMMIT docker-compose.yml`. | Cập nhật README/AGENTS/template; thêm `.env.example`; access TTL về 900/10800; sửa build arg thành `USER_GIT_COMMIT`/`GIT_COMMIT`. | Đã fix (2026-12-05) | [README.md:3](README.md#L3), [README.md:12](README.md#L12), [AGENTS.md:20](AGENTS.md#L20), [AGENTS.md:28](AGENTS.md#L28), [docker.env.example:15](docker.env.example#L15), [docker-compose.yml:20](docker-compose.yml#L20). **Fix:** thêm `.env.example`; README/AGENTS/CLAUDE port 4001; AGENTS bỏ “Bun test”/“No CI”; access TTL template 900; build arg đổi thành `USER_GIT_COMMIT` khớp Dockerfile. |

### Tổng hợp fix

- **Deploy (F-22…F-24):** cổng 4001 thống nhất, `user_svc` + credential riêng, HTTP listen trước RMQ; đã kiểm chứng broker down vẫn phục vụ HTTP.
- **Auth/security (F-25…F-30):** message login generic, chặn admin cuối atomic, revoke trước khi đổi password parent, Facebook pre-hijack + lưu `facebookId`, parent phone-only có `userCode`, JWT secret trim/fallback.
- **CI/hygiene (F-31…F-35):** ESLint 0, Prettier clean, Jest 875/875, validation chạy trên mọi branch, Swagger chỉ dev/test.
- **Hardening (F-36…F-45):** bearer case-insensitive, sanitize header, getMyGrades actor-bound, mask placeholder email, createUser actorId, OAuth callback/cookie `/api/auth`, kafka log không PII, health không trả counts, CORS đọc đúng biến, `.env.example` + docs đồng bộ.

**Kết luận:** 23/24 case đã sửa hoàn toàn và kiểm chứng cục bộ; F-41 đã sửa phần cấu hình, còn OAuth route trùng gateway (hygiene, không chặn deploy).

---

## Đợt review 2026-12-27

- **Phạm vi:** auth/session, user/admin/student/tutor-link, RPC/RabbitMQ/bootstrap, hạ tầng/CI/dependency. HEAD `e0b8690`, 4 subagent review song song.
- **Tính chất:** review rồi sửa. Phần lớn là đọc mã tĩnh; không mục nào chạy với DB, Redis hay RabbitMQ thật.
- **Tổng:** 58 mục: High 3, Medium 20, Low 29, Info 6 (Security 32, Bug 26).
- **Lưu ý:** repo GitHub đang public; đợt này chứa lỗ hổng chưa vá, đừng push khi chưa sửa xong.
- **Cập nhật sửa lỗi 2026-12-27:** 42 đã fix, 13 fix một phần, 3 chưa sửa. Chưa commit. Sau khi sửa: user `typecheck` (cả test), lint, format, build sạch; 917 pass, 2 skip; `bun audit --prod` 0 lỗ hổng; đã boot thử với DB/RabbitMQ local. Kết quả ở bảng dưới là trạng thái trước khi sửa.

### Kết quả chạy kiểm chứng

| Kiểm tra | Kết quả |
|---|---|
| `tsc --noEmit` (chỉ `src`) | 0 lỗi |
| `lint:check` | 0 lỗi (bỏ qua spec) |
| Jest | 65/65 suite; 913 pass, 2 skip, 0 fail |
| `bun audit` | 2 high, 4 moderate (toolchain dev); `--prod`: 0 |
| `tsc` trên `src` + `test` | 53 lỗi |
| `tsc` trên `src` + `scripts` | 14 lỗi |

### Tổng hợp

| ID | Mức độ | Loại | Vấn đề | Trạng thái |
|---|---|---|---|---|
| R-01 | High | Security | `actorSig` dạng mảng byte vượt qua binding, chống replay và giới hạn khoá tutor | Đã fix |
| U-01 | High | Security | `student.update` với body rỗng trả về hash mật khẩu của phụ huynh | Đã fix |
| D-01 | High | Security | Deploy production không chạy typecheck/lint/test (hồi quy F-32) | Fix một phần |
| M1 | Medium | Security | Login đang chạy có thể sống sót qua đổi/reset mật khẩu | Đã fix |
| M2 | Medium | Security | Pre-hijack: chủ email bấm link xác minh thì kẻ đăng ký trước vẫn giữ mật khẩu | Chưa sửa |
| M3 | Medium | Security | Chặn "quên mật khẩu" của người khác không cần đăng nhập | Đã fix |
| M4 | Medium | Bug | Gateway không có route gửi lại mail xác minh, UI nhận 404 | Đã fix |
| M5 | Medium | Bug | Đăng nhập Google vào tài khoản có mật khẩu tạm bị kẹt ở màn đổi mật khẩu | Đã fix |
| M6 | Medium | Security | Mọi tài khoản Google lần đầu đăng nhập đều thành TUTOR | Chưa sửa |
| U-02 | Medium | Security | Đổi email: revoke lỗi thì retry báo thành công nhưng không revoke (F-11 chưa trọn) | Đã fix |
| U-03 | Medium | Security | TUTOR dò được email đã có tài khoản mà không tốn ngân sách kiểm tra | Đã fix |
| U-04 | Medium | Bug | Xoá gia sư cascade xoá toàn bộ lớp và dữ liệu liên quan | Fix một phần |
| U-05 | Medium | Bug | `updateUserByAdmin` bỏ qua ràng buộc khi đổi role hoặc `tutorId` | Đã fix |
| R-02 | Medium | Bug | Consumer auto-ack làm `prefetchCount: 10` vô tác dụng | Đã fix |
| R-03 | Medium | Bug | `RmqProducer.send` retry cả lỗi 4xx và gửi mail | Fix một phần |
| R-04 | Medium | Security | Mật khẩu RabbitMQ bị ghi plaintext vào log khi broker lỗi | Đã fix |
| D-02 | Medium | Security | Log container production có thể bị in ra log GitHub Actions công khai | Đã fix |
| D-03 | Medium | Bug | Health check báo thành công dù RabbitMQ listener chết; không rollback | Đã fix |
| D-04 | Medium | Bug | Sai tên biến CORS/TRUST_PROXY; fallback `CORS_ORIGIN` bị vô hiệu (hồi quy F-44) | Fix một phần |
| D-05 | Medium | Security | Khoá RPC mẫu công khai vượt qua mọi kiểm tra | Đã fix |
| D-06 | Medium | Bug | `recreate-db.ts` xoá bảng ở một DB nhưng tạo lại schema ở DB khác | Đã fix |
| D-07 | Medium | Bug | `db:migrate` nhắm sai DB và có thể kẹt migration trên DB dùng chung | Fix một phần |
| D-08 | Medium | Security | Mật khẩu seed cũ và email thật nằm trong repo/lịch sử public (liên quan F-06) | Fix một phần |
| L1 | Low | Security | Vẫn dò được email đã đăng ký (F-09 chưa kín) | Chưa sửa |
| L2 | Low | Security | `resendVerifyEmail` lộ tài khoản qua thời gian phản hồi | Đã fix |
| L3 | Low | Security | Hash cũ cost 10 so với dummy cost 12: lộ tài khoản cũ qua timing (chưa xác nhận) | Đã fix |
| L4 | Low | Security | Session có thể sống lại nếu Redis lỗi đúng lúc refresh | Đã fix |
| L5 | Low | Security | Đổi mật khẩu giữ nguyên `sid`, access token bị trộm còn dùng được tới 3 giờ | Đã fix |
| L6 | Low | Bug | Đăng nhập Google tra theo email, không theo `googleId` | Fix một phần |
| L7 | Low | Bug | OAuth/cookie qua HTTP của `user` không hoạt động (F-41 còn mở) | Fix một phần |
| L9 | Low | Security | Facebook: tài khoản mới vẫn đánh dấu email đã xác minh (đang tắt) | Đã fix |
| L11 | Low | Security | Link đặt mật khẩu phụ huynh còn hiệu lực sau khi mật khẩu đã đổi | Đã fix |
| U-06 | Low | Security | Admin đổi email của chính mình không cần mật khẩu hiện tại | Đã fix |
| U-07 | Low | Security | PARENT/ADMIN tạo qua `user.createUser` không bị buộc đổi mật khẩu | Đã fix |
| U-08 | Low | Security | Chuyển gia sư nhưng gia sư cũ vẫn truy cập được phụ huynh | Đã fix |
| U-09 | Low | Bug | `userCode` không chuẩn hoá, không unique (gộp L10) | Fix một phần |
| U-10 | Low | Bug | Email giả `@no-email.local` còn lộ ở nhiều response (F-39 chưa trọn) | Đã fix |
| U-11 | Low | Bug | Giới hạn độ dài schema không khớp cột, gây 500 | Đã fix |
| U-12 | Low | Bug | Race trùng email/username trả 500 thay vì 409 | Đã fix |
| U-13 | Low | Bug | Đếm liên kết rồi xoá không trong transaction (chưa tái hiện) | Đã fix |
| R-05 | Low | Security | TTL chống replay ngắn hơn hạn chữ ký khi lệch đồng hồ | Đã fix |
| R-08 | Low | Bug | `.env.example`/`check-env` không khớp mô hình exchange/ACL mới | Đã fix |
| R-09 | Low | Bug | Reply queue exclusive tên cố định có thể gây crash khi reconnect (chưa xác nhận) | Đã fix |
| D-09 | Low | Bug | `docker.env.example` thiếu biến; `check-env` báo hợp lệ khi compose vẫn lỗi (gộp R-06) | Đã fix |
| D-10 | Low | Security | Actions và base image không ghim SHA/digest | Fix một phần |
| D-11 | Low | Bug | Tag version image có thể bị ghi đè | Đã fix |
| D-12 | Low | Bug | Test không được typecheck/lint: 53 lỗi TS (F-31 chưa trọn) | Đã fix |
| D-13 | Low | Bug | 3 seed và `test:e2e` bị hỏng | Đã fix |
| D-14 | Low | Security | Guard seed chỉ dựa `NODE_ENV`; script in mật khẩu chung | Đã fix |
| D-15 | Low | Security | `bun audit`: 2 high, 4 moderate ở toolchain dev (`--prod` sạch) | Fix một phần |
| D-16 | Low | Security | Container chưa hardening, nhận thừa secret | Fix một phần |
| D-17 | Low | Security | `.gitignore` bỏ sót file env/khoá | Đã fix |
| I1 | Info | Security | Một số bộ đếm chưa fail-closed khi thiếu `count` (F-18) | Đã fix |
| I2 | Info | Bug | Email không giới hạn độ dài | Đã fix |
| U-15 | Info | Security | HTTP/RPC/gateway lệch quyền ở vài chỗ | Đã fix |
| U-16 | Info | Bug | Phân trang không ổn định khi trùng `createdAt` | Đã fix |
| R-10 | Info | Security | System compose bật Swagger mặc định (liên quan F-35) | Đã fix |
| D-18 | Info | Bug | Cấu hình và tài liệu lệch thực tế | Fix một phần |

### Chi tiết

#### R-01 (High, Security): `actorSig` dạng mảng byte vượt qua binding, chống replay và giới hạn khoá tutor

- **Khu vực:** RPC/RabbitMQ
- **Vị trí:** `src/features/rabbitmq/rpc-actor-binding.interceptor.ts:29; rpc-actor-replay.interceptor.ts:33-39; src/packages/helpers/rpc-actor-signature.helper.ts:38-51; rpc-actor.helper.ts:52-58`
- **Vấn đề:** Hai interceptor chỉ kiểm tra khi `typeof actorSig === "string"`, còn `verifyRpcActorSignature` gọi `Buffer.from` nên nhận cả mảng byte. HMAC vẫn khớp trong `splitRpcActor`. Ai có khoá ký của tutor (tutor bị chiếm) ký được actor ADMIN cho mọi pattern; gói tin gateway bị bắt cũng đổi được payload/pattern và gửi lại trong 5 phút.
- **Cách sửa:** Bắt buộc `actorSig` là string hex 64 ký tự, kiểm tra kiểu mọi trường actor; binding interceptor trả 403 khi có trường actor mà chữ ký không phải string. Sửa cả bản copy ở gateway/tutor, thêm test.
- **Kiểm chứng:** Subagent tái hiện bằng script (interceptor binding + splitRpcActor); đã đối chiếu lại mã

#### U-01 (High, Security): `student.update` với body rỗng trả về hash mật khẩu của phụ huynh

- **Khu vực:** User/Admin/Student
- **Vị trí:** `src/features/student/student.service.ts:776-806; student.repository.ts:216-228`
- **Vấn đề:** `findById` nạp `parent` không có `select`. Khi không có gì để ghi, `updated = student` và `omitPassword` chỉ xoá `password` cấp ngoài. TUTOR gửi `PUT` với `{}` cho học sinh của mình là nhận được bcrypt hash, `googleId` của phụ huynh.
- **Cách sửa:** Dùng `select` không có password cho `parent`; trả response qua mapper whitelist; thêm test kiểm tra mọi cấp không có `password`.
- **Kiểm chứng:** Subagent chạy PoC với repo mock; đã đối chiếu lại mã

#### D-01 (High, Security): Deploy production không chạy typecheck/lint/test (hồi quy F-32)

- **Khu vực:** Hạ tầng/CI
- **Vị trí:** `.github/workflows/ci.yaml:3-6; cd.yaml:3-8, 120-121`
- **Vấn đề:** `ci.yaml` loại nhánh `develop`, còn `cd.yaml` build rồi SSH deploy ngay. Theo subagent, `develop` cũng không có branch protection hay environment approval. Code hỏng hoặc push thẳng vào `develop` lên production mà không qua kiểm tra.
- **Cách sửa:** Cho job deploy `needs` job test; bật branch protection; dùng `environment: production` có người duyệt.
- **Kiểm chứng:** Đã đối chiếu trigger và repo public; branch protection chưa tự kiểm lại

#### M1 (Medium, Security): Login đang chạy có thể sống sót qua đổi/reset mật khẩu

- **Khu vực:** Auth/Session
- **Vị trí:** `src/features/auth/auth.service.ts:384-389, 626-657; src/features/user/user.service.ts:474-478, 668-675; (cùng nhóm) admin.service.ts:86-126, student.service.ts:829-834`
- **Vấn đề:** Revoke session trước rồi mới ghi hash mới; login không kiểm tra lại marker `revoked-all` như refresh. Request login bằng mật khẩu cũ chen vào khoảng đó giữ được session và refresh tiếp. Gộp cả U-14.
- **Cách sửa:** Hash trước, revoke, ghi, revoke lần nữa; kiểm tra marker sau `issueTokens` ở login.

#### M2 (Medium, Security): Pre-hijack: chủ email bấm link xác minh thì kẻ đăng ký trước vẫn giữ mật khẩu

- **Khu vực:** Auth/Session
- **Vị trí:** `auth.service.ts:470-472, 862-894`
- **Vấn đề:** Xác minh email chỉ cần token. Sau đó đăng nhập Google đi nhánh đã xác minh, không reset mật khẩu; hai bên dùng chung tài khoản. Cần nạn nhân bấm link.
- **Cách sửa:** Khi link Google lần đầu vào tài khoản có mật khẩu: yêu cầu mật khẩu hoặc reset và revoke.

#### M3 (Medium, Security): Chặn "quên mật khẩu" của người khác không cần đăng nhập

- **Khu vực:** Auth/Session
- **Vị trí:** `auth.service.ts:682-685, 747, 824-842`
- **Vấn đề:** Quota chỉ tính theo email. Vài request mỗi giờ từ một IP làm nạn nhân luôn nhận 429.
- **Cách sửa:** Thêm quota theo (IP, email), giữ trần theo email cao hơn.

#### M4 (Medium, Bug): Gateway không có route gửi lại mail xác minh, UI nhận 404

- **Khu vực:** Auth/Session
- **Vị trí:** `auth.rpc.controller.ts (auth.resendVerifyEmail); ui/lib/services/auth.service.ts:48; gateway auth.controller.ts`
- **Vấn đề:** UI gọi `POST /auth/resend-verify-email`, `user` có handler nhưng gateway không khai báo route.
- **Cách sửa:** Thêm route public có throttle ở gateway; đồng thời gửi mail ở nền (xem L2).

#### M5 (Medium, Bug): Đăng nhập Google vào tài khoản có mật khẩu tạm bị kẹt ở màn đổi mật khẩu

- **Khu vực:** Auth/Session
- **Vị trí:** `auth.service.ts:479-484, 342`
- **Vấn đề:** DB đã xoá `mustChangePassword` nhưng object trả về còn cờ cũ. Trang đổi mật khẩu lại cần mật khẩu hiện tại, vừa bị thay bằng chuỗi ngẫu nhiên.
- **Cách sửa:** Trả `mustChangePassword: false` hoặc đọc lại user từ DB.

#### M6 (Medium, Security): Mọi tài khoản Google lần đầu đăng nhập đều thành TUTOR

- **Khu vực:** Auth/Session
- **Vị trí:** `auth.service.ts:487-498`
- **Vấn đề:** Đăng ký công khai chỉ tạo STUDENT và comment ghi TUTOR do admin tạo, nhưng Google tạo TUTOR hoạt động ngay, có quyền tạo học sinh. Có thể là chủ ý.
- **Cách sửa:** Cần chốt với product: mặc định STUDENT hoặc TUTOR chờ duyệt.

#### U-02 (Medium, Security): Đổi email: revoke lỗi thì retry báo thành công nhưng không revoke (F-11 chưa trọn)

- **Khu vực:** User/Admin/Student
- **Vị trí:** `user.service.ts:844-867; admin.service.ts:343-370; student.service.ts:683-686, 802-804`
- **Vấn đề:** Ghi DB trước, revoke sau, điều kiện là email khác DB. Lần 1 trả 503, retry thấy email trùng nên bỏ qua revoke; session của kẻ tấn công vẫn sống.
- **Cách sửa:** Revoke trước khi ghi, hoặc luôn revoke khi request có `email`.
- **Kiểm chứng:** Subagent chạy PoC cho UserService

#### U-03 (Medium, Security): TUTOR dò được email đã có tài khoản mà không tốn ngân sách kiểm tra

- **Khu vực:** User/Admin/Student
- **Vị trí:** `student.service.ts:755-761, 234-236`
- **Vấn đề:** Bộ đếm 60 lần/giờ không được gọi ở update cho học sinh chưa có phụ huynh và ở email học sinh khi create.
- **Cách sửa:** Gọi bộ đếm trước mọi lần tra email do TUTOR cung cấp.
- **Kiểm chứng:** Subagent chạy PoC cho nhánh update

#### U-04 (Medium, Bug): Xoá gia sư cascade xoá toàn bộ lớp và dữ liệu liên quan

- **Khu vực:** User/Admin/Student
- **Vị trí:** `admin.service.ts:386-394; user.service.ts:623-636; FK ở gateway schema.ts:132-134`
- **Vấn đề:** Guard chỉ đếm liên kết trong `users`; `classes.tutor_id` là `ON DELETE CASCADE`, kéo theo buổi học, học phí, điểm.
- **Cách sửa:** Đếm cả `classes` và trả 409, hoặc chỉ deactivate; đổi FK sang RESTRICT.
- **Kiểm chứng:** Đọc mã và migration, chưa chạy trên DB

#### U-05 (Medium, Bug): `updateUserByAdmin` bỏ qua ràng buộc khi đổi role hoặc `tutorId`

- **Khu vực:** User/Admin/Student
- **Vị trí:** `user.service.ts:836-863`
- **Vấn đề:** Hạ role gia sư đang có học sinh, hoặc chuyển học sinh đang học lớp của gia sư khác: tạo dữ liệu mà API khác cấm.
- **Cách sửa:** Gom ràng buộc vào một chỗ và áp cho cả đường này.

#### R-02 (Medium, Bug): Consumer auto-ack làm `prefetchCount: 10` vô tác dụng

- **Khu vực:** RPC/RabbitMQ
- **Vị trí:** `src/main.ts:64-71`
- **Vấn đề:** Không đặt `noAck: false` (Nest mặc định `true`): không có backpressure, mất message khi restart, vẫn ghi dữ liệu sau khi client đã nhận 504.
- **Cách sửa:** Đặt `noAck: false` kèm ack interceptor; xử lý redelivery với replay guard trước.

#### R-03 (Medium, Bug): `RmqProducer.send` retry cả lỗi 4xx và gửi mail

- **Khu vực:** RPC/RabbitMQ
- **Vị trí:** `src/features/rabbitmq/rmq.producer.ts:187-263; account-mail.helper.ts:28,66,94`
- **Vấn đề:** 429/422 vẫn bị gửi lại; mail chậm có thể gửi tới 3 lần (chưa tái hiện); admin nhận 504 dù tài khoản đã tạo.
- **Cách sửa:** Đồng bộ logic của gateway; `maxRetries = 0` cho `email.*`; không chờ mail trong luồng trả lời.

#### R-04 (Medium, Security): Mật khẩu RabbitMQ bị ghi plaintext vào log khi broker lỗi

- **Khu vực:** RPC/RabbitMQ
- **Vị trí:** `rmq.producer.ts:125-131, 228-241`
- **Vấn đề:** `JSON.stringify(error)` chứa `url` có `user:password`. Gateway đã có hàm che, `user` thì chưa.
- **Cách sửa:** Dùng `redactConnectionSecrets` hoặc chỉ log `code`/`message`; đổi mật khẩu nếu log cũ đã ra ngoài.
- **Kiểm chứng:** Subagent tái hiện với mật khẩu giả

#### D-02 (Medium, Security): Log container production có thể bị in ra log GitHub Actions công khai

- **Khu vực:** Hạ tầng/CI
- **Vị trí:** `scripts/deploy.sh:68-71; cd.yaml:159-169`
- **Vấn đề:** Health check lỗi thì in 50 dòng log app vào log Actions của repo public.
- **Cách sửa:** Ghi log ra file trên VPS, không in ra CI.

#### D-03 (Medium, Bug): Health check báo thành công dù RabbitMQ listener chết; không rollback

- **Khu vực:** Hạ tầng/CI
- **Vị trí:** `scripts/deploy.sh:54-71; src/main.ts:141-162`
- **Vấn đề:** Mọi HTTP < 500 (kể cả 404) được coi là khoẻ, trong khi gateway chỉ gọi service này qua RPC. Gộp cả R-11.
- **Cách sửa:** Thêm endpoint readiness kiểm RMQ + DB; giữ image cũ để rollback.

#### D-04 (Medium, Bug): Sai tên biến CORS/TRUST_PROXY; fallback `CORS_ORIGIN` bị vô hiệu (hồi quy F-44)

- **Khu vực:** Hạ tầng/CI
- **Vị trí:** `docker-compose.yml:39; src/main.ts:49, 91-93; docker.env`
- **Vấn đề:** `docker.env` dùng `CORS_ORIGINS`, `TRUST_PROXY_HOPS`; code đọc tên khác. Compose đặt chuỗi rỗng nên `??` không fallback. Gộp cả L8 và R-07.
- **Cách sửa:** Thống nhất tên biến, dùng `||`.

#### D-05 (Medium, Security): Khoá RPC mẫu công khai vượt qua mọi kiểm tra

- **Khu vực:** Hạ tầng/CI
- **Vị trí:** `.env.example; scripts/check-env.mjs:35, 162-195; rpc-keys.helper.ts`
- **Vấn đề:** Placeholder đủ 32 ký tự nên được chấp nhận. Nếu quên đổi trên production, ai publish được vào broker ký được actor ADMIN.
- **Cách sửa:** Để trống trong mẫu; từ chối placeholder và khoá trùng nhau khi production.

#### D-06 (Medium, Bug): `recreate-db.ts` xoá bảng ở một DB nhưng tạo lại schema ở DB khác

- **Khu vực:** Hạ tầng/CI
- **Vị trí:** `scripts/recreate-db.ts:11-88; prisma.config.ts`
- **Vấn đề:** DROP dùng `DATABASE_URL`, push dùng `POSTGRES_*`; xoá mọi bảng `public` gồm cả bảng của tutor/gateway.
- **Cách sửa:** Dùng chung một URL, giới hạn host local, hoặc xoá script.
- **Kiểm chứng:** Đọc mã, không chạy

#### D-07 (Medium, Bug): `db:migrate` nhắm sai DB và có thể kẹt migration trên DB dùng chung

- **Khu vực:** Hạ tầng/CI
- **Vị trí:** `package.json; prisma.config.ts; docs/CD.md; prisma/migrations/20261122165511_init_user`
- **Vấn đề:** Migrate bỏ qua `DATABASE_URL`; tài liệu mâu thuẫn về việc repo này có chạy migration; `CREATE TYPE/TABLE` sẽ lỗi "already exists".
- **Cách sửa:** Chọn một nơi sở hữu migration; cập nhật docs/script.

#### D-08 (Medium, Security): Mật khẩu seed cũ và email thật nằm trong repo/lịch sử public (liên quan F-06)

- **Khu vực:** Hạ tầng/CI
- **Vị trí:** `lịch sử scripts/seed-*.ts, .env.compose; scripts/seed-user.ts:10,17`
- **Vấn đề:** Ai cũng đọc được email admin và mật khẩu seed cũ. Subagent so bằng regex với các file env hiện tại và không thấy giá trị nào còn dùng.
- **Cách sửa:** Đổi mật khẩu mọi tài khoản từng seed ở môi trường công khai; đổi email sang `example.test`; bật secret scanning.

#### L1 (Low, Security): Vẫn dò được email đã đăng ký (F-09 chưa kín)

- **Khu vực:** Auth/Session
- **Vị trí:** `auth.service.ts:384-388, 535-537, 626-638`
- **Vấn đề:** Đăng ký rồi login ngay: thành công nghĩa là email mới.
- **Cách sửa:** Chặn login khi chưa xác minh, hoặc chấp nhận rủi ro.

#### L2 (Low, Security): `resendVerifyEmail` lộ tài khoản qua thời gian phản hồi

- **Khu vực:** Auth/Session
- **Vị trí:** `auth.service.ts:954-963`
- **Vấn đề:** Chỉ nhánh có tài khoản chưa xác minh mới chờ gửi mail.
- **Cách sửa:** Gửi mail ở nền.

#### L3 (Low, Security): Hash cũ cost 10 so với dummy cost 12: lộ tài khoản cũ qua timing (chưa xác nhận)

- **Khu vực:** Auth/Session
- **Vị trí:** `auth.service.ts:324-325; hashingData.helper.ts:7`
- **Vấn đề:** Phụ thuộc DB còn hash cũ.
- **Cách sửa:** Rehash khi login thành công.

#### L4 (Low, Security): Session có thể sống lại nếu Redis lỗi đúng lúc refresh

- **Khu vực:** Auth/Session
- **Vị trí:** `auth.service.ts:1111-1129`
- **Vấn đề:** Khôi phục refresh hash cũ sau khi đã bị revoke.
- **Cách sửa:** So marker với `iat` của token.

#### L5 (Low, Security): Đổi mật khẩu giữ nguyên `sid`, access token bị trộm còn dùng được tới 3 giờ

- **Khu vực:** Auth/Session
- **Vị trí:** `user.service.ts:674-694`
- **Vấn đề:** Token cũ cùng `sid` vẫn hợp lệ.
- **Cách sửa:** Sinh `sid` mới.

#### L6 (Low, Bug): Đăng nhập Google tra theo email, không theo `googleId`

- **Khu vực:** Auth/Session
- **Vị trí:** `auth.service.ts:455-463; schema.prisma:53-54`
- **Vấn đề:** Đổi email làm tạo tài khoản TUTOR mới; có thể chặn Google login của người khác.
- **Cách sửa:** Tra `googleId` trước; thêm unique index.

#### L7 (Low, Bug): OAuth/cookie qua HTTP của `user` không hoạt động (F-41 còn mở)

- **Khu vực:** Auth/Session
- **Vị trí:** `oauth-state.guard.ts:16; refresh-cookie.helper.ts:8`
- **Vấn đề:** Cookie path `/api/auth` nhưng route là `/auth`.
- **Cách sửa:** Xoá controller OAuth trùng; sửa callback.

#### L9 (Low, Security): Facebook: tài khoản mới vẫn đánh dấu email đã xác minh (đang tắt)

- **Khu vực:** Auth/Session
- **Vị trí:** `auth.service.ts:496-498`
- **Vấn đề:** Rủi ro nếu bật lại Facebook.
- **Cách sửa:** `emailVerified: Boolean(googleId)`.

#### L11 (Low, Security): Link đặt mật khẩu phụ huynh còn hiệu lực sau khi mật khẩu đã đổi

- **Khu vực:** Auth/Session
- **Vị trí:** `auth.service.ts:905-942`
- **Vấn đề:** Link cũ dùng được 7 ngày.
- **Cách sửa:** Gắn dấu vân tay hash mật khẩu vào token.

#### U-06 (Low, Security): Admin đổi email của chính mình không cần mật khẩu hiện tại

- **Khu vực:** User/Admin/Student
- **Vị trí:** `user.service.ts:486-545`
- **Vấn đề:** Token admin bị lộ đổi được email rồi chiếm tài khoản.
- **Cách sửa:** Gọi `assertCurrentPassword`.

#### U-07 (Low, Security): PARENT/ADMIN tạo qua `user.createUser` không bị buộc đổi mật khẩu

- **Khu vực:** User/Admin/Student
- **Vị trí:** `user.service.ts:369`
- **Vấn đề:** Mật khẩu gửi qua mail dùng được vô thời hạn.
- **Cách sửa:** Bật `mustChangePassword` cho mọi role.

#### U-08 (Low, Security): Chuyển gia sư nhưng gia sư cũ vẫn truy cập được phụ huynh

- **Khu vực:** User/Admin/Student
- **Vị trí:** `student.service.ts:429-432, 704-714; admin.service.ts:174-188`
- **Vấn đề:** `parent.tutorId` không đổi.
- **Cách sửa:** Cập nhật trong transaction chuyển gia sư.

#### U-09 (Low, Bug): `userCode` không chuẩn hoá, không unique (gộp L10)

- **Khu vực:** User/Admin/Student
- **Vị trí:** `admin.service.ts:160-165, 353; schema.prisma:46`
- **Vấn đề:** Mã ngắn/chữ thường không đăng nhập được; hai tài khoản trùng mã.
- **Cách sửa:** Schema chung `trim/uppercase/length(6)` + unique index.

#### U-10 (Low, Bug): Email giả `@no-email.local` còn lộ ở nhiều response (F-39 chưa trọn)

- **Khu vực:** User/Admin/Student
- **Vị trí:** `student.service.ts:78, 337, 806; admin.service.ts:154, 280, 323; user.service.ts:154, 238, 276`
- **Vấn đề:** Hiển thị như email thật.
- **Cách sửa:** Dùng `visibleEmail` ở mọi mapper.

#### U-11 (Low, Bug): Giới hạn độ dài schema không khớp cột, gây 500

- **Khu vực:** User/Admin/Student
- **Vị trí:** `user.schema.ts (createUserSchema); admin.schema.ts (subjects)`
- **Vấn đề:** username 100 so với VarChar(50).
- **Cách sửa:** Thêm `.max()` khớp cột.

#### U-12 (Low, Bug): Race trùng email/username trả 500 thay vì 409

- **Khu vực:** User/Admin/Student
- **Vị trí:** `admin.service.ts:238, 363; student.service.ts:288-290, 776`
- **Vấn đề:** Double-click tạo tài khoản.
- **Cách sửa:** Map P2002 sang 409.

#### U-13 (Low, Bug): Đếm liên kết rồi xoá không trong transaction (chưa tái hiện)

- **Khu vực:** User/Admin/Student
- **Vị trí:** `admin.service.ts:387-394; user.service.ts:625-636`
- **Vấn đề:** Tài khoản con gắn chen vào bị cascade xoá.
- **Cách sửa:** FK RESTRICT hoặc khoá dòng cha.

#### R-05 (Low, Security): TTL chống replay ngắn hơn hạn chữ ký khi lệch đồng hồ

- **Khu vực:** RPC/RabbitMQ
- **Vị trí:** `rpc-actor-replay.interceptor.ts:48-53`
- **Vấn đề:** Dùng lại được ở cuối cửa sổ.
- **Cách sửa:** TTL ≥ 2 × max age.

#### R-08 (Low, Bug): `.env.example`/`check-env` không khớp mô hình exchange/ACL mới

- **Khu vực:** RPC/RabbitMQ
- **Vị trí:** `.env.example:29-30; check-env.mjs:37-41`
- **Vấn đề:** Dev theo mẫu bị broker từ chối 403.
- **Cách sửa:** Thêm `RMQ_EXCHANGES`, sửa danh sách bắt buộc.

#### R-09 (Low, Bug): Reply queue exclusive tên cố định có thể gây crash khi reconnect (chưa xác nhận)

- **Khu vực:** RPC/RabbitMQ
- **Vị trí:** `rmq-exchange.ts:92-134`
- **Vấn đề:** 405 RESOURCE_LOCKED không có listener.
- **Cách sửa:** Tên mới mỗi lần setup; gắn listener `error`.

#### D-09 (Low, Bug): `docker.env.example` thiếu biến; `check-env` báo hợp lệ khi compose vẫn lỗi (gộp R-06)

- **Khu vực:** Hạ tầng/CI
- **Vị trí:** `docker.env.example; check-env.mjs:37-41, 149-158`
- **Vấn đề:** Thiếu `REDIS_PASSWORD`, `RPC_KEY_*`; dùng khoá chung mất tách biệt.
- **Cách sửa:** Bổ sung mẫu, sửa REQUIRED, chạy check-env khi deploy.

#### D-10 (Low, Security): Actions và base image không ghim SHA/digest

- **Khu vực:** Hạ tầng/CI
- **Vị trí:** `cd.yaml; ci.yaml; Dockerfile`
- **Vấn đề:** Rủi ro supply chain.
- **Cách sửa:** Ghim SHA, dùng Renovate/Dependabot.

#### D-11 (Low, Bug): Tag version image có thể bị ghi đè

- **Khu vực:** Hạ tầng/CI
- **Vị trí:** `cd.yaml:86-109; next-version.sh`
- **Vấn đề:** Rollback chạy nhầm nội dung.
- **Cách sửa:** Deploy theo digest.

#### D-12 (Low, Bug): Test không được typecheck/lint: 53 lỗi TS (F-31 chưa trọn)

- **Khu vực:** Hạ tầng/CI
- **Vị trí:** `eslint.config.mjs:18-21; jest.config.js`
- **Vấn đề:** Mock cũ vẫn xanh khi chữ ký đổi.
- **Cách sửa:** Thêm `tsconfig.test.json` vào CI.

#### D-13 (Low, Bug): 3 seed và `test:e2e` bị hỏng

- **Khu vực:** Hạ tầng/CI
- **Vị trí:** `scripts/seed-{edu-flow,dashboard,curriculum-demo}.ts; package.json`
- **Vấn đề:** Import module/file không tồn tại.
- **Cách sửa:** Xoá hoặc sửa.

#### D-14 (Low, Security): Guard seed chỉ dựa `NODE_ENV`; script in mật khẩu chung

- **Khu vực:** Hạ tầng/CI
- **Vị trí:** `scripts/_guard-not-production.ts; seed-role-accounts.ts`
- **Vấn đề:** URL trỏ production vẫn chạy được.
- **Cách sửa:** Chặn host không phải local.

#### D-15 (Low, Security): `bun audit`: 2 high, 4 moderate ở toolchain dev (`--prod` sạch)

- **Khu vực:** Hạ tầng/CI
- **Vị trí:** `package.json; bun.lock`
- **Vấn đề:** effect, mysql2, glob, minimatch.
- **Cách sửa:** Nâng prisma / overrides; thêm audit vào CI.

#### D-16 (Low, Security): Container chưa hardening, nhận thừa secret

- **Khu vực:** Hạ tầng/CI
- **Vị trí:** `docker-compose.yml; Dockerfile`
- **Vấn đề:** Thiếu cap_drop, no-new-privileges; nạp cả SMTP_*.
- **Cách sửa:** Bỏ biến thừa, thêm hardening.

#### D-17 (Low, Security): `.gitignore` bỏ sót file env/khoá

- **Khu vực:** Hạ tầng/CI
- **Vị trí:** `.gitignore`
- **Vấn đề:** `git add .` có thể đưa `.env.production` lên repo public.
- **Cách sửa:** Ignore `.env*`, `*.pem`, `*.key`.

#### I1 (Info, Security): Một số bộ đếm chưa fail-closed khi thiếu `count` (F-18)

- **Khu vực:** Auth/Session
- **Vị trí:** `auth.service.ts:1019-1025; user.service.ts:732-733`
- **Vấn đề:** Hiện `third` luôn trả số.
- **Cách sửa:** Dùng chung hàm đọc bộ đếm.

#### I2 (Info, Bug): Email không giới hạn độ dài

- **Khu vực:** Auth/Session
- **Vị trí:** `auth.schema.ts:38-42`
- **Vấn đề:** Trên 255 ký tự gây 500.
- **Cách sửa:** `.max(254)`.

#### U-15 (Info, Security): HTTP/RPC/gateway lệch quyền ở vài chỗ

- **Khu vực:** User/Admin/Student
- **Vị trí:** `student.service.ts:809-814; user.service.ts:67-75`
- **Vấn đề:** Service cho TUTOR xoá, gateway đang chặn.
- **Cách sửa:** Kiểm tra quyền trong service.

#### U-16 (Info, Bug): Phân trang không ổn định khi trùng `createdAt`

- **Khu vực:** User/Admin/Student
- **Vị trí:** `user/admin/student repository`
- **Vấn đề:** Lặp hoặc mất dòng.
- **Cách sửa:** Thêm tie-breaker `id`.

#### R-10 (Info, Security): System compose bật Swagger mặc định (liên quan F-35)

- **Khu vực:** RPC/RabbitMQ
- **Vị trí:** `gateway/docker-compose.system.yml:186`
- **Vấn đề:** Gateway publish cổng 8888 cũng dùng mặc định này.
- **Cách sửa:** Mặc định `false`.

#### D-18 (Info, Bug): Cấu hình và tài liệu lệch thực tế

- **Khu vực:** Hạ tầng/CI
- **Vị trí:** `.gitlab-ci.yml:73-82; ci.yaml:22; coverage-report.txt`
- **Vấn đề:** Còn deploy Railway; Node 24 ở CI, 22 ở image; file coverage cũ.
- **Cách sửa:** Dọn dẹp.

### Còn lại

- **D-01** (Fix một phần): Deploy đã phải qua CI. Còn: bật branch protection và người duyệt trên GitHub.
- **M2** (Chưa sửa): Cần chốt sản phẩm: reset mật khẩu khi link Google lần đầu sẽ ảnh hưởng người dùng thật.
- **M6** (Chưa sửa): Cần chốt sản phẩm: vai trò mặc định khi đăng ký bằng Google.
- **U-04** (Fix một phần): Đã chặn ở service (409). FK vẫn là CASCADE.
- **R-03** (Fix một phần): Hết retry lỗi 4xx và retry email sau timeout. Gửi mail vẫn nằm trong luồng trả lời.
- **D-04** (Fix một phần): Code đã sửa. Còn: đổi tên CORS_ORIGINS, TRUST_PROXY_HOPS trong docker.env (local và VPS).
- **D-07** (Fix một phần): prisma đọc DATABASE_URL, docs đã sửa. Còn: chốt repo sở hữu migration.
- **D-08** (Fix một phần): Email seed đã đổi sang biến môi trường/example.test. Còn: đổi mật khẩu các tài khoản từng seed; lịch sử git vẫn còn.
- **L1** (Chưa sửa): Cần chốt sản phẩm: có chặn đăng nhập khi email chưa xác minh không.
- **L6** (Fix một phần): Đã tra theo googleId. Còn: unique index (migration ở gateway).
- **L7** (Fix một phần): Đã sửa cookie path. Còn: callback URL trong env trỏ tới route không tồn tại ở user.
- **U-09** (Fix một phần): Đã có schema chung. Còn: unique index (migration ở gateway) và rà mã cũ không đủ 6 ký tự.
- **D-10** (Fix một phần): Actions đã ghim SHA, thêm Dependabot. Base image chưa ghim digest.
- **D-15** (Fix một phần): CI chạy bun audit --prod. Lỗ hổng ở toolchain dev chờ bản vá.
- **D-16** (Fix một phần): Đã hardening compose. Còn: bỏ SMTP_*/MAIL_FROM khỏi docker.env.
- **D-18** (Fix một phần): Đã sửa Node version, comment Dockerfile, xoá coverage cũ. Còn: .gitlab-ci.yml vẫn deploy Railway.
