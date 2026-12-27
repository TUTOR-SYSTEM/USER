import type { TranslationDict } from './translate';

/**
 * Error messages keyed by a stable code. Services throw the code (via
 * `ERROR_MESSAGES.*`); `HttpExceptionFilter` localizes it using `request.language`.
 */
export const ERROR_TRANSLATIONS = {
  // Auth
  EMAIL_EXISTS: { vi: 'Email đã tồn tại', en: 'Email already exists' },
  // S5: one generic answer for every parent-email conflict, so it does not reveal which emails have accounts
  PARENT_EMAIL_UNAVAILABLE: {
    vi: 'Không thể dùng email này cho phụ huynh',
    en: 'This email cannot be used for the parent',
  },
  TOO_MANY_PARENT_EMAIL_CHECKS: {
    vi: 'Quá nhiều lần nhập email phụ huynh, vui lòng thử lại sau',
    en: 'Too many parent email checks, try again later',
  },
  USERNAME_EXISTS: { vi: 'Tên đăng nhập đã tồn tại', en: 'Username already exists' },
  USER_NOT_FOUND: { vi: 'Không tìm thấy người dùng', en: 'User not found' },
  FORBIDDEN_USER_ACTION: {
    vi: 'Bạn không có quyền thực hiện thao tác này trên người dùng này',
    en: 'You are not allowed to perform this action on this user',
  },
  CANNOT_MODIFY_OWN_STATUS: {
    vi: 'Không thể khoá hoặc xoá chính tài khoản của bạn',
    en: 'You cannot deactivate or delete your own account',
  },
  LAST_ADMIN_CANNOT_BE_REMOVED: {
    vi: 'Không thể khoá hoặc xoá quản trị viên hoạt động cuối cùng',
    en: 'Cannot deactivate or delete the last active admin',
  },
  USER_HAS_LINKED_ACCOUNTS: {
    vi: 'Không thể xoá: tài khoản đang được liên kết với học sinh hoặc phụ huynh khác',
    en: 'Cannot delete: the account is still linked to other students or parents',
  },
  INVALID_LINK_TARGET: {
    vi: 'Tài khoản liên kết không hợp lệ (sai vai trò hoặc không tồn tại)',
    en: 'Invalid linked account (wrong role or not found)',
  },
  OAUTH_ACCOUNT_NOT_LINKABLE: {
    vi: 'Email này đã thuộc một tài khoản không thể đăng nhập bằng mạng xã hội',
    en: 'This email belongs to an account that cannot sign in with a social provider',
  },
  EMAIL_NOT_FOUND: { vi: 'Email không tồn tại', en: 'Email does not exist' },
  USER_CODE_NOT_FOUND: { vi: 'Mã người dùng không tồn tại', en: 'User code does not exist' },
  ACCOUNT_NO_PASSWORD: {
    vi: 'Tài khoản này đăng nhập bằng Google/Facebook, không có mật khẩu',
    en: 'This account signs in with Google or Facebook and has no password',
  },
  EMAIL_NOT_VERIFIED: {
    vi: 'Email chưa được xác minh — vui lòng mở liên kết trong thư xác minh rồi đăng nhập lại',
    en: 'Email not verified — open the link in the verification mail, then sign in again',
  },
  INVALID_CREDENTIALS: {
    vi: 'Thông tin đăng nhập không đúng',
    en: 'Invalid credentials',
  },
  INVALID_PASSWORD: { vi: 'Mật khẩu không đúng', en: 'Invalid password' },
  FACEBOOK_LINK_REQUIRES_SIGN_IN: {
    vi: 'Email này đã có tài khoản. Hãy đăng nhập bằng mật khẩu hoặc Google trước khi dùng Facebook',
    en: 'This email already has an account. Sign in with your password or Google before using Facebook',
  },
  MUST_CHANGE_PASSWORD: {
    vi: 'Bạn phải đổi mật khẩu tạm thời trước khi tiếp tục',
    en: 'You must change your temporary password first',
  },
  // Generic duplicate answer for register/create: never says which field (or email) already exists.
  ACCOUNT_ALREADY_EXISTS: {
    vi: 'Không thể tạo tài khoản với thông tin này',
    en: 'An account cannot be created with these details',
  },
  INVALID_SESSION: {
    vi: 'Phiên đăng nhập không hợp lệ, vui lòng đăng nhập lại',
    en: 'Session is no longer valid, please sign in again',
  },
  SESSION_CHECK_UNAVAILABLE: {
    vi: 'Không thể xác minh phiên đăng nhập lúc này, vui lòng thử lại',
    en: 'Could not verify the session right now, please try again',
  },
  NEW_PASSWORD_MUST_DIFFER: {
    vi: 'Mật khẩu mới phải khác mật khẩu hiện tại',
    en: 'New password must be different from the current password',
  },
  INVALID_RESET_PASSWORD_TOKEN: {
    vi: 'Mã đặt lại mật khẩu không hợp lệ',
    en: 'Invalid reset password token',
  },
  INVALID_RESET_OTP: {
    vi: 'Mã xác nhận không đúng hoặc đã hết hạn',
    en: 'Invalid or expired reset code',
  },
  RESET_OTP_TOO_MANY_ATTEMPTS: {
    vi: 'Nhập sai mã quá nhiều lần. Vui lòng yêu cầu mã mới',
    en: 'Too many incorrect attempts. Please request a new code',
  },
  INVALID_PARENT_SETUP_TOKEN: {
    vi: 'Liên kết đặt mật khẩu không hợp lệ hoặc đã hết hạn',
    en: 'Invalid or expired password setup link',
  },
  INVALID_VERIFY_EMAIL_TOKEN: {
    vi: 'Mã xác minh email không hợp lệ hoặc đã hết hạn',
    en: 'Invalid or expired email verification token',
  },
  AUTH_VERIFY_EMAIL_TOKEN_REQUIRED: {
    vi: 'Thiếu mã xác minh email',
    en: 'Email verification token is required',
  },
  AUTH_VERIFY_EMAIL_TOKEN_INVALID: {
    vi: 'Mã xác minh email không hợp lệ',
    en: 'Invalid email verification token',
  },
  USER_NOT_ACTIVE: { vi: 'Tài khoản chưa được kích hoạt', en: 'User is not active' },
  FAILED_TO_RESET_PASSWORD: { vi: 'Đặt lại mật khẩu thất bại', en: 'Failed to reset password' },
  FAILED_TO_UPDATE_PASSWORD: { vi: 'Cập nhật mật khẩu thất bại', en: 'Failed to update password' },
  INVALID_USER_ID: { vi: 'ID người dùng không hợp lệ', en: 'Invalid user ID' },
  USER_ALREADY_LOGGED_OUT: { vi: 'Người dùng đã đăng xuất', en: 'User already logged out' },
  INVALID_TOKEN_PAYLOAD: { vi: 'Nội dung token không hợp lệ', en: 'Invalid token payload' },
  INVALID_TOKEN_TYPE: { vi: 'Loại token không hợp lệ', en: 'Invalid token type' },
  INVALID_OR_EXPIRED_REFRESH_TOKEN: {
    vi: 'Refresh token không hợp lệ hoặc đã hết hạn',
    en: 'Invalid or expired refresh token',
  },
  USER_NO_LONGER_EXISTS: { vi: 'Người dùng không còn tồn tại', en: 'User no longer exists' },
  FAILED_TO_CREATE_USER: { vi: 'Tạo người dùng thất bại', en: 'Failed to create user' },
  FEATURE_NOT_AVAILABLE: {
    vi: 'Tính năng này hiện không khả dụng',
    en: 'This feature is currently unavailable',
  },

  // Auth validation (Zod schema messages)
  AUTH_EMAIL_REQUIRED: { vi: 'Vui lòng nhập email', en: 'Email is required' },
  AUTH_EMAIL_INVALID: { vi: 'Email không hợp lệ', en: 'Invalid email address' },
  AUTH_USERNAME_REQUIRED: { vi: 'Vui lòng nhập tên đăng nhập', en: 'Username is required' },
  AUTH_USERNAME_MAX: {
    vi: 'Tên đăng nhập tối đa 50 ký tự',
    en: 'Username must be at most 50 characters',
  },
  AUTH_PASSWORD_REQUIRED: { vi: 'Vui lòng nhập mật khẩu', en: 'Password is required' },
  AUTH_PASSWORD_MIN: {
    vi: 'Mật khẩu phải có ít nhất 8 ký tự',
    en: 'Password must be at least 8 characters long',
  },
  AUTH_PASSWORD_MAX: {
    vi: 'Mật khẩu không được quá 100 ký tự',
    en: 'Password must be at most 100 characters long',
  },
  AUTH_PASSWORD_MAX_BYTES: {
    vi: 'Mật khẩu quá dài: tối đa 72 byte UTF-8 (có thể ít hơn 72 ký tự nếu có chữ có dấu)',
    en: 'Password is too long: at most 72 bytes in UTF-8 (fewer than 72 characters if it has accented letters)',
  },
  MANAGED_PASSWORD_MAX: {
    vi: 'Mật khẩu không được quá 20 ký tự',
    en: 'Password must be at most 20 characters long',
  },
  AUTH_PASSWORD_LOWERCASE: {
    vi: 'Mật khẩu phải có ít nhất một chữ thường (a-z)',
    en: 'Password must include at least one lowercase letter (a-z)',
  },
  AUTH_PASSWORD_UPPERCASE: {
    vi: 'Mật khẩu phải có ít nhất một chữ hoa (A-Z)',
    en: 'Password must include at least one uppercase letter (A-Z)',
  },
  AUTH_PASSWORD_DIGIT: {
    vi: 'Mật khẩu phải có ít nhất một chữ số (0-9)',
    en: 'Password must include at least one digit (0-9)',
  },
  AUTH_PASSWORD_SPECIAL: {
    vi: 'Mật khẩu phải có ít nhất một ký tự đặc biệt',
    en: 'Password must include at least one special character (any symbol that is not a letter or digit)',
  },
  AUTH_FIRST_NAME_REQUIRED: { vi: 'Vui lòng nhập tên', en: 'First name is required' },
  AUTH_FIRST_NAME_MAX: {
    vi: 'Tên không được quá 25 ký tự',
    en: 'First name must be less than 25 characters long',
  },
  AUTH_LAST_NAME_REQUIRED: { vi: 'Vui lòng nhập họ', en: 'Last name is required' },
  AUTH_LAST_NAME_MAX: {
    vi: 'Họ không được quá 25 ký tự',
    en: 'Last name must be less than 25 characters long',
  },
  AUTH_REFRESH_TOKEN_REQUIRED: {
    vi: 'Thiếu refresh token',
    en: 'Refresh token is required',
  },
  AUTH_RESET_TOKEN_REQUIRED: {
    vi: 'Thiếu mã đặt lại mật khẩu',
    en: 'Reset password token is required',
  },
  AUTH_OTP_REQUIRED: {
    vi: 'Vui lòng nhập mã xác nhận',
    en: 'Verification code is required',
  },
  AUTH_OTP_INVALID: {
    vi: 'Mã xác nhận phải gồm 6 chữ số',
    en: 'Verification code must be 6 digits',
  },
  AUTH_RESET_TOKEN_INVALID: {
    vi: 'Mã đặt lại mật khẩu không hợp lệ',
    en: 'Invalid reset password token',
  },
  AUTH_CONFIRM_PASSWORD_REQUIRED: {
    vi: 'Vui lòng nhập lại mật khẩu',
    en: 'Confirm password is required',
  },
  AUTH_CONFIRM_PASSWORD_MIN: {
    vi: 'Mật khẩu xác nhận phải có ít nhất 6 ký tự',
    en: 'Confirm password must be at least 6 characters long',
  },
  AUTH_CONFIRM_PASSWORD_MAX: {
    vi: 'Mật khẩu xác nhận không được quá 25 ký tự',
    en: 'Confirm password must be less than 25 characters long',
  },
  AUTH_CONFIRM_PASSWORD_MISMATCH: {
    vi: 'Mật khẩu xác nhận không khớp với mật khẩu',
    en: 'Confirm password must be the same as password',
  },
  AUTH_USERNAME_INVALID: { vi: 'Tên đăng nhập không hợp lệ', en: 'Username is invalid' },
  AUTH_USERNAME_TAKEN: { vi: 'Tên đăng nhập đã được sử dụng', en: 'Username is already taken' },
  AUTH_TOO_MANY_REQUESTS: {
    vi: 'Đã gửi quá nhiều yêu cầu cho địa chỉ này, vui lòng thử lại sau 1 giờ',
    en: 'Too many requests for this address, please try again in an hour',
  },
  RESET_OTP_WINDOW_LOCKED: {
    vi: 'Nhập sai mã quá nhiều lần trong 1 giờ, vui lòng thử lại sau',
    en: 'Too many wrong codes in the last hour, please try again later',
  },
  SECURITY_CHECK_UNAVAILABLE: {
    vi: 'Hệ thống tạm thời chưa xử lý được yêu cầu, vui lòng thử lại',
    en: 'The request could not be processed right now, please try again',
  },
  PASSWORD_CHANGED_SIGN_IN_AGAIN: {
    vi: 'Mật khẩu đã được đổi, nhưng phiên hiện tại không được gia hạn. Vui lòng đăng nhập lại',
    en: 'Your password was changed, but this session could not be renewed. Please sign in again',
  },
  CURRENT_PASSWORD_TOO_MANY_ATTEMPTS: {
    vi: 'Nhập sai mật khẩu hiện tại quá nhiều lần, vui lòng thử lại sau',
    en: 'Too many wrong current-password attempts, please try again later',
  },
  EMAIL_NOT_REGISTERED: { vi: 'Email chưa được đăng ký', en: 'This email is not registered' },
  AUTH_ROLE_INVALID: { vi: 'Vai trò không hợp lệ', en: 'Invalid role' },
  AUTH_USER_CODE_REQUIRED: { vi: 'Vui lòng nhập mã người dùng', en: 'User code is required' },
  AUTH_USER_CODE_LENGTH: {
    vi: 'Mã người dùng phải gồm 6 ký tự',
    en: 'User code must be 6 characters',
  },

  // UUID
  USER_ID_MUST_BE_UUID: { vi: 'ID người dùng phải là UUID', en: 'User Id must be uuid' },
  CLASS_ID_MUST_BE_UUID: { vi: 'ID lớp học phải là UUID', en: 'Class Id must be uuid' },
  SCHEDULE_ID_MUST_BE_UUID: { vi: 'ID lịch học phải là UUID', en: 'Schedule Id must be uuid' },
  SESSION_ID_MUST_BE_UUID: { vi: 'ID buổi học phải là UUID', en: 'Session Id must be uuid' },
  CURRICULUM_ID_MUST_BE_UUID: {
    vi: 'curriculumId phải là UUID hợp lệ',
    en: 'curriculumId must be a valid UUID',
  },
  CHAPTER_ID_MUST_BE_UUID: {
    vi: 'chapterId phải là UUID hợp lệ',
    en: 'chapterId must be a valid UUID',
  },
  LESSON_ID_INVALID: { vi: 'ID bài học không hợp lệ', en: 'Invalid lesson id' },
  CHAPTER_ID_INVALID: { vi: 'ID chương không hợp lệ', en: 'Invalid chapter id' },
  CURRICULUM_ID_INVALID: { vi: 'ID chương trình học không hợp lệ', en: 'Invalid curriculum id' },
  TUTOR_ID_MUST_BE_UUID: { vi: 'ID gia sư phải là UUID', en: 'Tutor Id must be uuid' },
  ID_MUST_BE_UUID: { vi: 'ID phải là UUID', en: 'id must be uuid' },
  TUTOR_ID_INVALID: { vi: 'tutorId phải là UUID', en: 'tutorId must be uuid' },
  CLASS_ID_INVALID: { vi: 'classId phải là UUID', en: 'classId must be uuid' },

  // Class
  CLASS_NAME_EXISTS: { vi: 'Tên lớp học đã tồn tại', en: 'Class name already exists' },
  CLASS_CODE_EXISTS: { vi: 'Mã lớp học đã tồn tại', en: 'Class code already exists' },
  CLASS_NOT_FOUND: { vi: 'Không tìm thấy lớp học', en: 'Class not found' },
  USER_NOT_EXIST: { vi: 'Người dùng không tồn tại', en: 'User does not exist' },
  TUTOR_NOT_FOUND: { vi: 'Không tìm thấy gia sư', en: 'Tutor not found' },
  CLASS_TUTOR_CONFLICT: {
    vi: 'Học sinh đang học lớp của gia sư khác nên không thể đổi gia sư quản lý. Hãy chuyển học sinh khỏi lớp đó trước.',
    en: 'The student is enrolled in a class of another tutor; remove them from that class first',
  },
  STUDENT_NOT_FOUND: { vi: 'Không tìm thấy học sinh', en: 'Student not found' },
  USER_NOT_A_STUDENT: { vi: 'Người dùng không phải học sinh', en: 'User is not a student' },
  UNABLE_TO_GENERATE_UNIQUE_CODE: {
    vi: 'Không tạo được mã duy nhất, vui lòng thử lại',
    en: 'Unable to generate unique code, please try again',
  },

  // Curriculum
  CURRICULUM_NOT_FOUND: { vi: 'Không tìm thấy chương trình học', en: 'Curriculum not found' },

  // Chapter
  CHAPTER_NOT_FOUND: { vi: 'Không tìm thấy chương', en: 'Chapter not found' },

  // Lesson
  LESSON_NOT_FOUND: { vi: 'Không tìm thấy bài học', en: 'Lesson not found' },
  UPLOAD_THEORY_FAILED: { vi: 'Tải lên lý thuyết thất bại', en: 'Upload theory failed' },
  UPLOAD_EXERCISES_FAILED: { vi: 'Tải lên bài tập thất bại', en: 'Upload exercises failed' },

  // Exercise
  EXERCISE_NOT_FOUND: { vi: 'Không tìm thấy bài tập', en: 'Exercise not found' },
  EXERCISE_ALREADY_SUBMITTED: {
    vi: 'Bài tập đã được nộp cho buổi học này',
    en: 'Exercise already submitted for this session',
  },
  EXERCISE_ALREADY_GRADED: {
    vi: 'Bài tập đã được chấm — không thể nộp lại',
    en: 'Exercise already graded — cannot re-submit',
  },
  EXERCISE_SUBMIT_NOT_ALLOWED: {
    vi: 'Bạn không thể nộp bài tập này',
    en: 'You cannot submit this exercise',
  },
  EXERCISE_RE_SUBMIT_NOT_ALLOWED: {
    vi: 'Bạn chỉ có thể nộp lại bài tập của chính mình',
    en: 'You can only re-submit your own exercise',
  },
  EXERCISE_GRADE_NOT_ALLOWED: {
    vi: 'Chỉ gia sư phụ trách mới được chấm bài tập này',
    en: 'Only the assigned tutor can grade this exercise',
  },

  // Session
  SESSION_NOT_FOUND: { vi: 'Không tìm thấy buổi học', en: 'Session not found' },

  // Attendance
  ATTENDANCE_MARK_NOT_ALLOWED: {
    vi: 'Chỉ gia sư phụ trách mới được điểm danh buổi học này',
    en: 'Only the assigned tutor can mark attendance for this session',
  },

  // Schedule
  SCHEDULE_NOT_FOUND: { vi: 'Không tìm thấy lịch học', en: 'Schedule not found' },

  // Notification
  NOTIFICATION_NOT_FOUND: { vi: 'Không tìm thấy thông báo', en: 'Notification not found' },
  USER_ID_NOT_VALID: { vi: 'userId không hợp lệ', en: 'userId is not valid' },
  CLASS_ID_NOT_VALID: { vi: 'classId không hợp lệ', en: 'classId is not valid' },
  STUDENT_ID_NOT_VALID: { vi: 'studentId không hợp lệ', en: 'studentId is not valid' },

  // Tuition
  TUITION_RECORD_NOT_FOUND: { vi: 'Không tìm thấy hồ sơ học phí', en: 'Tuition record not found' },

  // User
  UNSUPPORTED_FIELD: { vi: 'Trường không được hỗ trợ', en: 'Unsupported field' },
  GRADE_NOT_FOUND: { vi: 'Không tìm thấy khối lớp', en: 'Grade not found' },
  INVALID_GRADE_IDS: {
    vi: 'Một hoặc nhiều ID khối lớp không hợp lệ',
    en: 'One or more grade IDs are invalid',
  },
  CURRENT_PASSWORD_INCORRECT: {
    vi: 'Mật khẩu hiện tại không đúng',
    en: 'Current password is incorrect',
  },
  UNABLE_TO_GENERATE_USERNAME: {
    vi: 'Không tạo được tên đăng nhập duy nhất',
    en: 'Cannot generate unique username',
  },
  UNABLE_TO_GENERATE_USER_CODE: {
    vi: 'Không tạo được mã người dùng duy nhất sau 5 lần thử',
    en: 'Cannot generate a unique user code after 5 attempts',
  },
  UPDATE_USER_AVATAR_FAILED: {
    vi: 'Thay đổi ảnh đại diện thất bại ...',
    en: 'Update user avatar failed ...',
  },

  // Admin
  ADMIN_INVALID_ID: { vi: 'ID không hợp lệ', en: 'Invalid id' },
  PARENT_NOT_FOUND: { vi: 'Không tìm thấy phụ huynh', en: 'Parent not found' },
  STUDENT_CANNOT_UPDATE_NAME: {
    vi: 'Học sinh không được tự thay đổi họ tên',
    en: 'Students are not allowed to update their own first/last name',
  },
  STUDENT_CANNOT_UPDATE_EMAIL: {
    vi: 'Học sinh không được tự thay đổi email',
    en: 'Students are not allowed to update their own email',
  },

  CANNOT_UPDATE_RESTRICTED_FIELDS: {
    vi: 'Bạn không được tự thay đổi các trường này (vai trò, trạng thái, mã, liên kết)',
    en: 'You are not allowed to update restricted fields (role, status, code, links) on your own account',
  },
  ACCOUNT_DEACTIVATED: { vi: 'Tài khoản đã bị vô hiệu hóa', en: 'Account has been deactivated' },
  TOO_MANY_LOGIN_ATTEMPTS: {
    vi: 'Đăng nhập sai quá nhiều lần, vui lòng thử lại sau',
    en: 'Too many failed sign-in attempts, please try again later',
  },
  TOO_MANY_LOGIN_ATTEMPTS_WAIT: {
    vi: 'Đăng nhập sai quá nhiều lần, vui lòng thử lại sau {} phút',
    en: 'Too many failed sign-in attempts, please try again in {} minutes',
  },
  OAUTH_STATE_INVALID: {
    vi: 'Phiên đăng nhập OAuth không hợp lệ hoặc đã hết hạn',
    en: 'Invalid or expired OAuth session',
  },

  // Upload
  KEY_QUERY_PARAM_REQUIRED: {
    vi: 'Thiếu tham số truy vấn "key"',
    en: 'key query param is required',
  },
  FILE_NOT_FOUND: { vi: 'Không tìm thấy tệp', en: 'File not found' },
  CLOUDFLARE_R2_NOT_CONFIGURED: {
    vi: 'Cloudflare R2 chưa được cấu hình',
    en: 'Cloudflare R2 not configured',
  },
  BAD_GATEWAY: {
    vi: 'Thiếu endpoint|accessKeyId|secretAccessKey',
    en: 'endpoint|accessKeyId|secretAccessKey not found',
  },

  // Auth guards
  CHECK_ROLE_USER_FAILED: {
    vi: 'Kiểm tra vai trò người dùng thất bại',
    en: 'Check role user failed',
  },
  UNAUTHORIZED: { vi: 'Chưa xác thực', en: 'Unauthorized' },
  ADMIN_ROLE_REQUIRED: { vi: 'Yêu cầu quyền quản trị', en: 'Admin role required' },
  PERMISSION_DENIED: {
    vi: 'Bạn không có quyền truy cập tài nguyên này',
    en: 'You do not have permission to access this resource',
  },

  // Student
  STUDENT_CODE_EXISTS: { vi: 'Mã học sinh đã tồn tại', en: 'Student code already exists' },
  STUDENT_TUTOR_REQUIRED: {
    vi: 'Vui lòng chọn gia sư quản lý',
    en: 'Please select a managing tutor',
  },

  // Generic
  VALIDATION_FAILED: { vi: 'Dữ liệu không hợp lệ', en: 'Validation failed' },

  // Mail
  MAIL_NOT_CONFIGURED: { vi: 'Email chưa được cấu hình', en: 'Mail is not configured' },
  MAIL_FROM_NOT_SET: { vi: 'MAIL_FROM chưa được thiết lập', en: 'MAIL_FROM is not set' },

  // Google
  GOOGLE_NO_PUBLIC_EMAIL: {
    vi: 'Tài khoản Google không có email công khai',
    en: 'Google account has no public email',
  },

  // Rate limit
  TOO_MANY_REQUESTS: {
    vi: 'Bạn đã gửi quá nhiều yêu cầu, vui lòng thử lại sau',
    en: 'Too many requests, please try again later',
  },

  // Hasher
  FAILED_TO_HASH_DATA: { vi: 'Băm dữ liệu thất bại', en: 'Failed to hash data' },
  FAILED_TO_VERIFY_DATA: { vi: 'Xác minh dữ liệu thất bại', en: 'Failed to verify data' },
} as const satisfies TranslationDict;
