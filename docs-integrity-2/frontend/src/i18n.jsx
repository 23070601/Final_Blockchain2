import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

const STORAGE_KEY = 'docguard.lang';
const initialLang = () => {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'vi' ? 'vi' : 'en';
  } catch {
    return 'en';
  }
};

const DICT = {
  // ---- Common / UI ----
  'common.loading': { en: 'Loading…', vi: 'Đang tải…' },
  'common.retry': { en: 'Retry', vi: 'Thử lại' },
  'common.cancel': { en: 'Cancel', vi: 'Hủy' },
  'common.confirm': { en: 'Confirm', vi: 'Xác nhận' },
  'common.close': { en: 'Close', vi: 'Đóng' },
  'common.saveChanges': { en: 'Save changes', vi: 'Lưu thay đổi' },
  'common.edit': { en: 'Edit', vi: 'Sửa' },
  'common.view': { en: 'View', vi: 'Xem' },
  'common.details': { en: 'Details', vi: 'Chi tiết' },
  'common.open': { en: 'Open', vi: 'Mở' },
  'common.refresh': { en: 'Refresh', vi: 'Làm mới' },
  'common.previous': { en: 'Previous', vi: 'Trước' },
  'common.next': { en: 'Next', vi: 'Tiếp' },
  'common.show': { en: 'Show', vi: 'Hiện' },
  'common.hide': { en: 'Hide', vi: 'Ẩn' },
  'common.never': { en: 'Never', vi: 'Chưa từng' },
  'common.errorTitle': { en: 'Something went wrong', vi: 'Đã xảy ra lỗi' },
  'common.unknownError': { en: 'Unknown error', vi: 'Lỗi không xác định' },
  'common.copy': { en: 'Copy {label}', vi: 'Sao chép {label}' },
  'common.value': { en: 'value', vi: 'giá trị' },
  'common.showing': { en: 'Showing {from}–{to} of {total}', vi: 'Hiển thị {from}–{to} trên {total}' },
  'common.restoringSession': { en: 'Restoring your session…', vi: 'Đang khôi phục phiên đăng nhập…' },
  'common.notFoundTitle': { en: 'Page not available', vi: 'Trang không khả dụng' },
  'common.notFoundDesc': { en: 'This page does not exist or your role cannot open it.', vi: 'Trang này không tồn tại hoặc vai trò của bạn không có quyền truy cập.' },
  'common.backOverview': { en: 'Back to overview', vi: 'Quay lại tổng quan' },
  'common.notFoundCrumb': { en: 'Not found', vi: 'Không tìm thấy' },
  'common.recordedLedger': { en: 'Recorded on the ledger.', vi: 'Đã ghi nhận lên sổ cái.' },

  // ---- Roles & Orgs ----
  'role.ADMIN': { en: 'Security Administrator', vi: 'Quản trị viên Bảo mật' },
  'role.AUDITOR': { en: 'Auditor', vi: 'Kiểm toán viên' },
  'org.ADMIN': { en: 'Security Org', vi: 'Tổ chức Bảo mật' },
  'org.AUDITOR': { en: 'Audit Org', vi: 'Tổ chức Kiểm toán' },
  'org.Org1MSP': { en: 'Security Org', vi: 'Tổ chức Bảo mật' },
  'org.Org2MSP': { en: 'Audit Org', vi: 'Tổ chức Kiểm toán' },

  // ---- Tags & States ----
  'tag.UNCHANGED': { en: 'Unchanged', vi: 'Không đổi' },
  'tag.MODIFIED': { en: 'Modified', vi: 'Đã sửa đổi' },
  'tag.TIMESTOMPED': { en: 'Timestomped', vi: 'Giả mạo thời gian' },
  'tag.ADDED': { en: 'Added', vi: 'Thêm mới' },
  'tag.DELETED': { en: 'Deleted', vi: 'Đã xóa' },
  'tag.LOW': { en: 'Low', vi: 'Thấp' },
  'tag.MEDIUM': { en: 'Medium', vi: 'Trung bình' },
  'tag.HIGH': { en: 'High', vi: 'Cao' },
  'tag.CRITICAL': { en: 'Critical', vi: 'Nghiêm trọng' },
  'tag.DRAFT': { en: 'Draft', vi: 'Nháp' },
  'tag.PROPOSED': { en: 'Awaiting approval', vi: 'Chờ phê duyệt' },
  'tag.APPROVED': { en: 'Approved', vi: 'Đã duyệt' },
  'tag.REJECTED': { en: 'Rejected', vi: 'Từ chối' },
  'tag.SUPERSEDED': { en: 'Superseded', vi: 'Đã thay thế' },
  'tag.OPEN': { en: 'Open', vi: 'Đang mở' },
  'tag.ACKNOWLEDGED': { en: 'Acknowledged', vi: 'Đã tiếp nhận' },
  'tag.RESOLVED': { en: 'Resolved', vi: 'Đã xử lý' },
  'tag.CLOSED': { en: 'Closed', vi: 'Đã đóng' },
  'tag.CLEAN': { en: 'Clean', vi: 'Nguyên vẹn' },
  'tag.TAMPERED': { en: 'Tampering detected', vi: 'Phát hiện xâm phạm' },
  'tag.INTACT': { en: 'Intact', vi: 'Nguyên vẹn' },
  'tag.NO_BASELINE': { en: 'No baseline', vi: 'Chưa có baseline' },
  'tag.NOT_SCANNED': { en: 'Not scanned yet', vi: 'Chưa quét' },
  'tag.VALID': { en: 'Valid', vi: 'Hợp lệ' },

  // ---- Time & Cron ----
  'time.justNow': { en: 'just now', vi: 'vừa xong' },
  'time.secAgo': { en: '{n}s ago', vi: '{n} giây trước' },
  'time.minAgo': { en: '{n} min ago', vi: '{n} phút trước' },
  'time.hourAgo': { en: '{n} h ago', vi: '{n} giờ trước' },
  'time.dayAgo': { en: '{n} d ago', vi: '{n} ngày trước' },
  'cron.everyMin': { en: 'Every minute', vi: 'Mỗi phút' },
  'cron.everyNMin': { en: 'Every {n} minutes', vi: 'Mỗi {n} phút' },
  'cron.everyHour': { en: 'Every hour', vi: 'Mỗi giờ' },
  'cron.dailyAt': { en: 'Daily at {time}', vi: 'Hàng ngày lúc {time}' },
  'cron.custom': { en: 'Custom schedule', vi: 'Lịch tùy chỉnh' },

  // ---- Navigation & Shell ----
  'nav.dashboard': { en: 'Overview', vi: 'Tổng quan' },
  'nav.directories': { en: 'Monitored directories', vi: 'Thư mục giám sát' },
  'nav.baselines': { en: 'Baselines', vi: 'Baseline' },
  'nav.scans': { en: 'Scan results', vi: 'Kết quả quét' },
  'nav.incidents': { en: 'Incidents', vi: 'Sự cố' },
  'nav.attestation': { en: 'Attestation lookup', vi: 'Tra cứu chứng thực' },
  'nav.ledger': { en: 'Ledger explorer', vi: 'Khám phá sổ cái' },
  'nav.users': { en: 'User management', vi: 'Quản lý người dùng' },
  'crumb.baselineHistory': { en: 'Baseline history', vi: 'Lịch sử baseline' },
  'crumb.scanDetail': { en: 'Scan detail', vi: 'Chi tiết phiên quét' },
  'crumb.incidentDetail': { en: 'Incident detail', vi: 'Chi tiết sự cố' },
  'shell.mainNav': { en: 'Main navigation', vi: 'Điều hướng chính' },
  'shell.channel': { en: 'Channel', vi: 'Kênh' },
  'shell.policy': { en: 'Policy AND(Security, Audit)', vi: 'Chính sách AND(Security, Audit)' },
  'shell.live': { en: 'Live', vi: 'Trực tiếp' },
  'shell.reconnecting': { en: 'Reconnecting…', vi: 'Đang kết nối lại…' },
  'shell.unreadAlerts': { en: '{n} unread alerts', vi: '{n} cảnh báo chưa đọc' },
  'shell.realtimeAlerts': { en: 'Real-time alerts', vi: 'Cảnh báo thời gian thực' },
  'shell.noAlerts': { en: 'No alerts yet. New events appear here instantly.', vi: 'Chưa có cảnh báo nào. Sự kiện mới sẽ xuất hiện ngay tại đây.' },
  'shell.accountMenu': { en: 'Account menu', vi: 'Menu tài khoản' },
  'shell.signedInAs': { en: 'Signed in as', vi: 'Đăng nhập với' },
  'shell.signOut': { en: 'Sign out', vi: 'Đăng xuất' },
  'shell.langLabel': { en: 'Switch language', vi: 'Đổi ngôn ngữ' },

  // ---- Live SSE & Background Jobs ----
  'alert.incidentOpened': { en: '{severity} incident on {dirId}', vi: 'Sự cố {severity} tại {dirId}' },
  'alert.incidentUpdated': { en: 'Incident {status}', vi: 'Sự cố chuyển sang {status}' },
  'alert.baselineProposed': { en: 'Baseline v{version} of {dirId} awaits approval', vi: 'Baseline v{version} của {dirId} chờ duyệt' },
  'alert.baselineApproved': { en: 'Baseline v{version} of {dirId} approved', vi: 'Baseline v{version} của {dirId} đã được duyệt' },
  'alert.baselineRejected': { en: 'Baseline v{version} of {dirId} rejected', vi: 'Baseline v{version} của {dirId} bị từ chối' },
  'alert.scanCompleted': { en: 'Scan of {dirId} finished: {verdict}', vi: 'Quét {dirId} hoàn tất: {verdict}' },
  'live.incidentToastTitle': { en: '{severity} incident on {dirId}', vi: 'Sự cố {severity} tại {dirId}' },
  'live.incidentToastMsg': { en: '{count} finding(s) detected. Open the incident to investigate.', vi: 'Phát hiện {count} biến động. Mở sự cố để điều tra ngay.' },
  'live.baselineToastTitle': { en: 'Baseline awaiting your approval', vi: 'Có baseline chờ bạn phê duyệt' },
  'job.failedTitle': { en: '{title} failed', vi: '{title} thất bại' },
  'job.startedTitle': { en: '{title} started', vi: 'Đã bắt đầu: {title}' },
  'job.working': { en: 'Working in the background…', vi: 'Đang xử lý nền…' },
  'job.scanCleanTitle': { en: 'Scan clean', vi: 'Quét nguyên vẹn' },
  'job.scanCleanMsg': { en: 'The directory matches the approved baseline.', vi: 'Thư mục khớp hoàn toàn với baseline đã duyệt.' },
  'job.tamperTitle': { en: 'Tampering detected', vi: 'Phát hiện xâm phạm' },
  'job.tamperMsg': { en: 'Incident {id} was opened.', vi: 'Đã mở sự cố {id}.' },
  'job.incompleteTitle': { en: 'Scan incomplete', vi: 'Quét chưa hoàn tất' },
  'job.incompleteMsg': { en: 'Some files could not be read.', vi: 'Một số tệp không thể đọc được.' },
  'job.baselineTitle': { en: 'Baseline proposed', vi: 'Đã đề xuất baseline' },
  'job.baselineMsg': { en: 'Version {version}: {count} files fingerprinted. An auditor must approve it.', vi: 'Phiên bản {version}: đã băm {count} tệp. Cần Kiểm toán viên phê duyệt.' },

  // ---- Login ----
  'login.heroTitle': { en: 'Protect document integrity with an immutable ledger', vi: 'Bảo vệ toàn vẹn tài liệu trên sổ cái bất biến' },
  'login.heroDesc': { en: 'Records, accounting files and system logs are fingerprinted and anchored on Hyperledger Fabric, so any silent edit, deletion or injected file is detected and cannot be hidden.', vi: 'Hồ sơ, chứng từ kế toán và nhật ký hệ thống được băm dấu vân tay và neo lên Hyperledger Fabric, giúp phát hiện mọi hành vi sửa ngầm, xóa hoặc chèn tệp lạ.' },
  'login.feat1': { en: 'SHA-256 fingerprints stored on the blockchain', vi: 'Dấu vân tay SHA-256 lưu trên blockchain' },
  'login.feat2': { en: 'Two-person baseline approval', vi: 'Quy tắc hai người phê duyệt baseline' },
  'login.feat3': { en: 'Real-time tamper alerts', vi: 'Cảnh báo xâm phạm theo thời gian thực' },
  'login.heroFooter': { en: 'Hyperledger Fabric 2.5 · Two organizations: Security Org and Audit Org', vi: 'Hyperledger Fabric 2.5 · Hai tổ chức: Security Org và Audit Org' },
  'login.title': { en: 'Sign in', vi: 'Đăng nhập' },
  'login.subtitle': { en: 'Use your DocGuard account to continue.', vi: 'Sử dụng tài khoản DocGuard để tiếp tục.' },
  'login.username': { en: 'Username', vi: 'Tên đăng nhập' },
  'login.usernamePlaceholder': { en: 'e.g. hang.nt', vi: 'vd: hang.nt' },
  'login.password': { en: 'Password', vi: 'Mật khẩu' },
  'login.showPw': { en: 'Show password', vi: 'Hiện mật khẩu' },
  'login.hidePw': { en: 'Hide password', vi: 'Ẩn mật khẩu' },
  'login.footer': { en: 'Version 1.0 · Blockchain and Financial Technology, Project 5', vi: 'Phiên bản 1.0 · Blockchain và Công nghệ tài chính, Đồ án 5' },

  // ---- Dashboard ----
  'dash.title': { en: 'Overview', vi: 'Tổng quan' },
  'dash.subtitle': { en: 'Live integrity status of every monitored directory, verified against the ledger.', vi: 'Trạng thái toàn vẹn thời gian thực của từng thư mục giám sát, đối chiếu với sổ cái.' },
  'dash.kpiDirs': { en: 'Monitored directories', vi: 'Thư mục giám sát' },
  'dash.kpiActive': { en: '{n} active', vi: '{n} đang bật' },
  'dash.kpiScans': { en: 'Scans today', vi: 'Lượt quét hôm nay' },
  'dash.kpiIncidents': { en: 'Open incidents', vi: 'Sự cố đang mở' },
  'dash.kpiNew': { en: '{n} new', vi: '{n} mới' },
  'dash.kpiNoneNew': { en: 'none new', vi: 'không có mới' },
  'dash.kpiPending': { en: 'Baselines awaiting approval', vi: 'Baseline chờ duyệt' },
  'dash.integrityCard': { en: 'Integrity status', vi: 'Trạng thái toàn vẹn' },
  'dash.integritySub': { en: 'Latest scan result per directory', vi: 'Kết quả quét gần nhất theo từng thư mục' },
  'dash.noDirsTitle': { en: 'No directories yet', vi: 'Chưa có thư mục nào' },
  'dash.noDirsDesc': { en: 'Add a directory to start monitoring.', vi: 'Thêm thư mục để bắt đầu giám sát.' },
  'dash.lastScan': { en: 'Last scan', vi: 'Lần quét cuối' },
  'dash.neverScanned': { en: 'Never scanned', vi: 'Chưa từng quét' },
  'dash.seriesCard': { en: 'Scans in the last 7 days', vi: 'Lượt quét trong 7 ngày qua' },
  'dash.seriesAria': { en: 'Scans per day over the last 7 days', vi: 'Biểu đồ lượt quét 7 ngày gần nhất' },
  'dash.latestIncidents': { en: 'Latest incidents', vi: 'Sự cố mới nhất' },
  'dash.viewAll': { en: 'View all', vi: 'Xem tất cả' },
  'dash.noIncidentsTitle': { en: 'No incidents', vi: 'Không có sự cố' },
  'dash.noIncidentsDesc': { en: 'Everything matches the approved baselines.', vi: 'Mọi tệp đều khớp với baseline đã duyệt.' },
  'dash.thIncident': { en: 'Incident', vi: 'Mã sự cố' },
  'dash.thDirectory': { en: 'Directory', vi: 'Thư mục' },
  'dash.thSeverity': { en: 'Severity', vi: 'Mức độ' },
  'dash.thStatus': { en: 'Status', vi: 'Trạng thái' },
  'dash.thDetected': { en: 'Detected', vi: 'Phát hiện' },
  'dash.recentActivity': { en: 'Recent ledger activity', vi: 'Hoạt động sổ cái gần đây' },
  'dash.committedBlocks': { en: 'Committed blocks', vi: 'Các khối đã xác nhận' },
  'dash.noActivity': { en: 'No ledger activity yet.', vi: 'Chưa có hoạt động nào trên sổ cái.' },
  'dash.blockN': { en: 'Block #{n}', vi: 'Khối #{n}' },

  // ---- Directories ----
  'dir.title': { en: 'Monitored directories', vi: 'Thư mục giám sát' },
  'dir.subtitle': { en: 'Folders fingerprinted on a schedule and compared with the baseline approved on the ledger.', vi: 'Các thư mục được băm định kỳ và đối chiếu với baseline đã được duyệt trên sổ cái.' },
  'dir.add': { en: 'Add directory', vi: 'Thêm thư mục' },
  'dir.editTitle': { en: 'Edit {id}', vi: 'Sửa {id}' },
  'dir.addTitle': { en: 'Add monitored directory', vi: 'Thêm thư mục giám sát' },
  'dir.saveDir': { en: 'Save directory', vi: 'Lưu thư mục' },
  'dir.updated': { en: 'Directory updated', vi: 'Đã cập nhật thư mục' },
  'dir.added': { en: 'Directory added', vi: 'Đã thêm thư mục' },
  'dir.writtenLedger': { en: 'The change was written to the ledger.', vi: 'Thay đổi đã được ghi lên sổ cái.' },
  'dir.name': { en: 'Name', vi: 'Tên hiển thị' },
  'dir.namePlaceholder': { en: 'Accounting records 2026', vi: 'Hồ sơ kế toán 2026' },
  'dir.path': { en: 'Server path', vi: 'Đường dẫn máy chủ' },
  'dir.pathHintEdit': { en: 'The monitored path cannot be changed after creation.', vi: 'Không thể đổi đường dẫn sau khi đã tạo thư mục.' },
  'dir.pathHintAdd': { en: 'Absolute path on the scanner host, e.g. /data/accounting', vi: 'Đường dẫn tuyệt đối trên máy quét, vd: /data/accounting' },
  'dir.schedule': { en: 'Scan schedule', vi: 'Lịch quét' },
  'dir.cronExpr': { en: 'Cron expression', vi: 'Biểu thức Cron' },
  'dir.cronHint': { en: 'Five fields: minute hour day month weekday', vi: '5 trường: phút giờ ngày tháng thứ' },
  'dir.exclude': { en: 'Exclude patterns', vi: 'Mẫu loại trừ' },
  'dir.excludeHint': { en: 'Comma separated, e.g. *.tmp, ~$*', vi: 'Ngăn cách bằng dấu phẩy, vd: *.tmp, ~$*' },
  'dir.enableMonitoring': { en: 'Enable monitoring', vi: 'Bật giám sát' },
  'dir.baselineNotice': { en: 'A directory needs a baseline approved by an auditor before scans become meaningful.', vi: 'Thư mục cần có baseline được Kiểm toán viên duyệt trước khi quét.' },
  'dir.searchPlaceholder': { en: 'Search by name, path or ID', vi: 'Tìm theo tên, đường dẫn hoặc mã' },
  'dir.filterAll': { en: 'All directories', vi: 'Tất cả thư mục' },
  'dir.filterOn': { en: 'Monitoring on', vi: 'Đang giám sát' },
  'dir.filterOff': { en: 'Monitoring off', vi: 'Đang tắt' },
  'dir.noMatch': { en: 'No matching directories', vi: 'Không có thư mục khớp' },
  'dir.noMatchDesc': { en: 'Try a different search.', vi: 'Thử từ khóa tìm kiếm khác.' },
  'dir.addFirst': { en: 'Add your first directory', vi: 'Thêm thư mục đầu tiên' },
  'dir.addFirstDesc': { en: 'Add a folder to start protecting its contents.', vi: 'Thêm thư mục để bắt đầu bảo vệ dữ liệu.' },
  'dir.thId': { en: 'ID', vi: 'Mã' },
  'dir.thName': { en: 'Name', vi: 'Tên' },
  'dir.thPath': { en: 'Path', vi: 'Đường dẫn' },
  'dir.thSchedule': { en: 'Schedule', vi: 'Lịch' },
  'dir.thBaseline': { en: 'Baseline', vi: 'Baseline' },
  'dir.thLastScan': { en: 'Last scan', vi: 'Lần quét cuối' },
  'dir.thMonitoring': { en: 'Monitoring', vi: 'Giám sát' },
  'dir.thActions': { en: 'Actions', vi: 'Thao tác' },
  'dir.scanNow': { en: 'Scan now', vi: 'Quét ngay' },
  'dir.scanTitle': { en: 'Scan of {id}', vi: 'Quét thư mục {id}' },
  'dir.scanTipOk': { en: 'Run a scan now', vi: 'Chạy quét ngay' },
  'dir.scanTipNeed': { en: 'Needs an approved baseline first', vi: 'Cần có baseline đã duyệt trước' },
  'dir.updateFail': { en: 'Could not update', vi: 'Không thể cập nhật' },

  // ---- Directory Baselines ----
  'bl.title': { en: 'Baselines of {id}', vi: 'Baseline của {id}' },
  'bl.backDirs': { en: '← Directories', vi: '← Danh sách thư mục' },
  'bl.proposeBtn': { en: 'Propose new baseline', vi: 'Đề xuất baseline mới' },
  'bl.waitPending': { en: 'Wait for the pending baseline to be decided', vi: 'Chờ baseline đang chờ duyệt được xử lý' },
  'bl.jobTitle': { en: 'Baseline proposal', vi: 'Đề xuất baseline' },
  'bl.starting': { en: 'Starting…', vi: 'Đang khởi tạo…' },
  'bl.activeBaseline': { en: 'Active baseline', vi: 'Baseline hiện hành' },
  'bl.files': { en: 'Files', vi: 'Số tệp' },
  'bl.totalSize': { en: 'Total size', vi: 'Tổng dung lượng' },
  'bl.fthLabel': { en: 'FTH (file-tree hash)', vi: 'FTH (băm cây nội dung)' },
  'bl.capturing': { en: 'Capturing baseline', vi: 'Đang chụp baseline' },
  'bl.capturingSub': { en: 'Hashing every file and writing the result to the ledger in chunks', vi: 'Băm từng tệp và ghi lên sổ cái theo từng phân đoạn (chunk)' },
  'bl.step1': { en: 'Scan the directory', vi: 'Quét thư mục' },
  'bl.step2': { en: 'Write chunks to the ledger', vi: 'Ghi chunk lên sổ cái' },
  'bl.step3': { en: 'Wait for auditor approval', vi: 'Chờ Kiểm toán viên duyệt' },
  'bl.nextStep': { en: 'Next step', vi: 'Bước tiếp theo' },
  'bl.waitingTitle': { en: 'Baseline v{version} is waiting for an auditor', vi: 'Baseline v{version} đang chờ Kiểm toán viên duyệt' },
  'bl.proposedByAgo': { en: 'Proposed by {user} · {ago}.', vi: 'Đề xuất bởi {user} · {ago}.' },
  'bl.openQueue': { en: 'Open the approval queue', vi: 'Mở hàng đợi phê duyệt' },
  'bl.tabVersions': { en: 'Versions', vi: 'Các phiên bản' },
  'bl.tabFiles': { en: 'Files', vi: 'Danh sách tệp' },
  'bl.emptyTitle': { en: 'No baseline yet', vi: 'Chưa có baseline nào' },
  'bl.emptyDesc': { en: 'Propose a baseline to fingerprint the directory. An auditor from the Audit Org must approve it.', vi: 'Hãy đề xuất baseline để ghi dấu vân tay thư mục. Kiểm toán viên (Audit Org) sẽ phê duyệt.' },
  'bl.thVersion': { en: 'Version', vi: 'Phiên bản' },
  'bl.thProposedBy': { en: 'Proposed by', vi: 'Người đề xuất' },
  'bl.thDecidedBy': { en: 'Decided by', vi: 'Người quyết định' },
  'bl.thNote': { en: 'Note', vi: 'Ghi chú' },
  'bl.viewFiles': { en: 'View files', vi: 'Xem tệp' },
  'bl.noFiles': { en: 'No files to show', vi: 'Không có tệp nào' },
  'bl.versionSelect': { en: 'Baseline version', vi: 'Phiên bản baseline' },
  'bl.thSha': { en: 'SHA-256', vi: 'SHA-256' },
  'bl.thSize': { en: 'Size', vi: 'Kích thước' },
  'bl.thModified': { en: 'Modified', vi: 'Chỉnh sửa lúc' },
  'bl.confirmTitle': { en: 'Propose a new baseline?', vi: 'Đề xuất baseline mới?' },
  'bl.confirmBtn': { en: 'Capture and propose', vi: 'Chụp và đề xuất' },
  'bl.confirmDesc': { en: 'The system will scan {path}, write the file fingerprints to the ledger and wait for an auditor to approve them. Until then, scans keep using the current baseline.', vi: 'Hệ thống sẽ quét {path}, ghi dấu vân tay các tệp lên sổ cái và chờ Kiểm toán viên duyệt. Trong lúc chờ, các lần quét vẫn dùng baseline hiện hành.' },

  // ---- Approvals ----
  'app.title': { en: 'Baseline approvals', vi: 'Phê duyệt baseline' },
  'app.subtitle': { en: 'Two-person rule: a baseline only becomes the reference after an auditor from another organization approves it.', vi: 'Quy tắc hai người: baseline chỉ có hiệu lực sau khi Kiểm toán viên thuộc tổ chức khác phê duyệt.' },
  'app.historyLink': { en: 'Baseline history is under each directory →', vi: 'Xem lịch sử baseline trong từng thư mục →' },
  'app.approvedAlert': { en: '{dirId} v{version} approved', vi: 'Đã duyệt {dirId} v{version}' },
  'app.rejectedAlert': { en: '{dirId} v{version} rejected', vi: 'Đã từ chối {dirId} v{version}' },
  'app.approvedToast': { en: 'Baseline approved', vi: 'Đã phê duyệt baseline' },
  'app.rejectedToast': { en: 'Baseline rejected', vi: 'Đã từ chối baseline' },
  'app.toastMsg': { en: '{dirId} v{version} was recorded on the ledger.', vi: '{dirId} v{version} đã được ghi nhận lên sổ cái.' },
  'app.tx': { en: 'Transaction', vi: 'Giao dịch' },
  'app.openLedger': { en: 'Open in ledger explorer', vi: 'Mở trong Khám phá sổ cái' },
  'app.emptyTitle': { en: 'No baselines awaiting approval', vi: 'Không có baseline nào chờ duyệt' },
  'app.emptyDesc': { en: 'When an administrator proposes a baseline it appears here instantly.', vi: 'Khi Quản trị viên đề xuất baseline mới, yêu cầu sẽ hiện ngay tại đây.' },
  'app.queue': { en: 'Approval queue ({n})', vi: 'Hàng đợi duyệt ({n})' },
  'app.queueMeta': { en: 'Proposed by {user} · {ago} · {count} files', vi: 'Đề xuất bởi {user} · {ago} · {count} tệp' },
  'app.ruleTitle': { en: 'Two-person rule enforced by the chaincode', vi: 'Quy tắc hai người được ép ở tầng chaincode' },
  'app.ruleDesc': { en: 'The approver must belong to a different organization than the proposer ({msp}). The ledger rejects any other identity, even if this application were compromised.', vi: 'Người duyệt phải thuộc tổ chức khác với người đề xuất ({msp}). Sổ cái từ chối mọi danh tính sai quy tắc, kể cả khi ứng dụng web bị vượt qua.' },
  'app.cardTitle': { en: '{name} · baseline v{version}', vi: '{name} · baseline v{version}' },
  'app.proposedAt': { en: 'Proposed at', vi: 'Thời điểm đề xuất' },
  'app.filesSize': { en: 'Files / size', vi: 'Số tệp / dung lượng' },
  'app.filesN': { en: '{n} files', vi: '{n} tệp' },
  'app.mthLabel': { en: 'MTH (modified-time hash)', vi: 'MTH (băm thời gian chỉnh sửa)' },
  'app.comparedWith': { en: 'Compared with current baseline v{version}', vi: 'So với baseline hiện hành v{version}' },
  'app.firstBaseline': { en: 'First baseline for this directory', vi: 'Baseline đầu tiên của thư mục này' },
  'app.firstBaselineDesc': { en: 'There is nothing to compare against. Review the file list below against your source of truth.', vi: 'Chưa có phiên bản trước để so sánh. Hãy đối chiếu danh sách tệp bên dưới với hồ sơ gốc.' },
  'app.diffAdded': { en: 'added', vi: 'thêm mới' },
  'app.diffRemoved': { en: 'removed', vi: 'đã xóa' },
  'app.diffModified': { en: 'modified', vi: 'đã sửa' },
  'app.diffTimeOnly': { en: 'time-only changes', vi: 'chỉ đổi thời gian' },
  'app.diffUnchanged': { en: 'unchanged', vi: 'không đổi' },
  'app.showFiles': { en: 'Show file list', vi: 'Hiện danh sách tệp' },
  'app.hideFiles': { en: 'Hide file list', vi: 'Ẩn danh sách tệp' },
  'app.loadingFiles': { en: 'Loading files…', vi: 'Đang tải danh sách tệp…' },
  'app.decision': { en: 'Your decision', vi: 'Quyết định của bạn' },
  'app.decisionNote': { en: 'Decision note', vi: 'Ghi chú quyết định' },
  'app.decisionHint': { en: 'Optional when approving, required when rejecting.', vi: 'Không bắt buộc khi duyệt, bắt buộc khi từ chối.' },
  'app.decisionPlaceholder': { en: 'e.g. Checked the file list against the paper originals', vi: 'vd: Đã đối chiếu danh sách tệp với chứng từ gốc' },
  'app.approve': { en: 'Approve', vi: 'Phê duyệt' },
  'app.reject': { en: 'Reject', vi: 'Từ chối' },
  'app.onlyAuditor': { en: 'Only an Auditor from the Audit Org can decide.', vi: 'Chỉ Kiểm toán viên (Audit Org) mới có quyền quyết định.' },
  'app.needNote': { en: 'A note is required to reject', vi: 'Cần nhập ghi chú khi từ chối' },
  'app.confirmApproveTitle': { en: 'Approve this baseline?', vi: 'Phê duyệt baseline này?' },
  'app.confirmRejectTitle': { en: 'Reject this baseline?', vi: 'Từ chối baseline này?' },
  'app.confirmApproveBtn': { en: 'Approve and write to ledger', vi: 'Duyệt và ghi lên sổ cái' },
  'app.confirmApproveDesc': { en: 'This permanently records your approval on the ledger. From now on scans of this directory are compared with this baseline.', vi: 'Quyết định duyệt được ghi vĩnh viễn lên sổ cái. Từ nay các lượt quét sẽ đối chiếu với baseline này.' },
  'app.confirmRejectDesc': { en: 'The rejection and your note are permanently recorded on the ledger. The administrator must propose a new baseline.', vi: 'Lý do từ chối được ghi vĩnh viễn lên sổ cái. Quản trị viên cần đề xuất lại baseline mới.' },

  // ---- Scans ----
  'scan.title': { en: 'Scan results', vi: 'Kết quả quét' },
  'scan.subtitle': { en: 'Every scan is written to the ledger. Open one to see exactly which files changed.', vi: 'Mỗi phiên quét đều được ghi lên sổ cái. Mở chi tiết để xem chính xác tệp nào thay đổi.' },
  'scan.noChanges': { en: 'No changes', vi: 'Không đổi' },
  'scan.exportFailed': { en: 'Export failed', vi: 'Xuất báo cáo thất bại' },
  'scan.verdict': { en: 'Verdict', vi: 'Kết luận' },
  'scan.all': { en: 'All', vi: 'Tất cả' },
  'scan.from': { en: 'From', vi: 'Từ ngày' },
  'scan.to': { en: 'To', vi: 'Đến ngày' },
  'scan.emptyTitle': { en: 'No scans match', vi: 'Không có lượt quét phù hợp' },
  'scan.emptyDesc': { en: 'Run a scan from the directories page, or change the filters.', vi: 'Chạy quét từ trang Thư mục giám sát hoặc thay đổi bộ lọc.' },
  'scan.thScan': { en: 'Scan', vi: 'Mã quét' },
  'scan.thStarted': { en: 'Started', vi: 'Bắt đầu' },
  'scan.thDuration': { en: 'Duration', vi: 'Thời lượng' },
  'scan.thChanges': { en: 'Changes', vi: 'Biến động' },
  'scan.thReport': { en: 'Report', vi: 'Báo cáo' },

  // ---- Scan Detail / Diff Viewer ----
  'sd.title': { en: 'Scan detail', vi: 'Chi tiết phiên quét' },
  'sd.backScans': { en: '← All scans', vi: '← Tất cả lượt quét' },
  'sd.verified': { en: 'Integrity verified', vi: 'Xác minh toàn vẹn' },
  'sd.tamperMsg': { en: '{count} difference(s) from baseline v{version} approved on the ledger.', vi: 'Phát hiện {count} sai khác so với baseline v{version} đã duyệt trên sổ cái.' },
  'sd.cleanMsg': { en: 'All {count} files match baseline v{version}.', vi: 'Toàn bộ {count} tệp khớp với baseline v{version}.' },
  'sd.openIncident': { en: 'Open incident', vi: 'Mở sự cố' },
  'sd.filesScanned': { en: 'Files scanned', vi: 'Tệp đã quét' },
  'sd.ledgerTx': { en: 'Ledger transaction', vi: 'Giao dịch sổ cái' },
  'sd.rootCompare': { en: 'Root hash comparison', vi: 'So sánh mã băm gốc (Merkle Root)' },
  'sd.rootSub': { en: 'If both root hashes match, no file changed. Otherwise the tree is walked to find the changed branch.', vi: 'Nếu cả 2 mã băm gốc khớp thì không tệp nào đổi. Ngược lại hệ thống duyệt cây để chỉ ra nhánh thay đổi.' },
  'sd.fthContent': { en: 'FTH (content)', vi: 'FTH (nội dung)' },
  'sd.mthTime': { en: 'MTH (modified time)', vi: 'MTH (thời gian sửa)' },
  'sd.baselineV': { en: 'Baseline v{version}', vi: 'Baseline v{version}' },
  'sd.thisScan': { en: 'This scan', vi: 'Lần quét này' },
  'sd.matches': { en: 'matches', vi: 'khớp' },
  'sd.differs': { en: 'differs', vi: 'sai khác' },
  'sd.treeTitle': { en: 'Directory tree', vi: 'Cây thư mục' },
  'sd.rootNode': { en: 'Monitored root', vi: 'Thư mục gốc' },
  'sd.allStates': { en: 'All states', vi: 'Tất cả trạng thái' },
  'sd.fileDetail': { en: 'File detail', vi: 'Chi tiết tệp' },
  'sd.selectPrompt': { en: 'Select a file in the tree to compare it with the baseline.', vi: 'Chọn một tệp ở cây thư mục bên trái để đối chiếu với baseline.' },
  'sd.forgedTitle': { en: 'Modification time forged', vi: 'Giả mạo thời gian chỉnh sửa (Timestomp)' },
  'sd.forgedDesc': { en: 'The content changed but the modification time stayed exactly as it was. This is the signature of a timestomping attack: only the content hash exposes it.', vi: 'Nội dung tệp đã bị thay đổi nhưng thời gian chỉnh sửa (mtime) vẫn giữ nguyên như cũ. Đây là dấu hiệu tấn công timestomp: chỉ mã băm nội dung SHA-256 mới phát hiện được.' },
  'sd.metaTitle': { en: 'Metadata tampering', vi: 'Can thiệp metadata thời gian' },
  'sd.metaDesc': { en: 'The content is intact but the modification time moved {dir}.', vi: 'Nội dung tệp còn nguyên nhưng thời gian chỉnh sửa bị đẩy {dir}.' },
  'sd.backward': { en: 'backward', vi: 'lùi về quá khứ' },
  'sd.forward': { en: 'forward', vi: 'tới tương lai' },
  'sd.expected': { en: 'Expected (baseline)', vi: 'Kỳ vọng (baseline)' },
  'sd.actual': { en: 'Actual', vi: 'Thực tế' },
  'sd.modifiedTime': { en: 'Modified time', vi: 'Thời gian chỉnh sửa' },

  // ---- Incidents ----
  'inc.title': { en: 'Incidents', vi: 'Sự cố bảo mật' },
  'inc.subtitle': { en: 'Each tampering detection opens an incident. An administrator investigates, an auditor closes it.', vi: 'Mỗi lần phát hiện xâm phạm sẽ mở một sự cố. Quản trị viên xử lý, Kiểm toán viên đóng sự cố.' },
  'inc.allSeverities': { en: 'All severities', vi: 'Mọi mức độ' },
  'inc.emptyTitle': { en: 'No incidents here', vi: 'Không có sự cố nào' },
  'inc.emptyDesc': { en: 'Nothing matches this filter. That is good news if you are looking for open problems.', vi: 'Không có sự cố nào khớp bộ lọc hiện tại.' },
  'inc.thFindings': { en: 'Findings', vi: 'Số biến động' },
  'inc.thHandledBy': { en: 'Handled by', vi: 'Người xử lý' },
  'inc.needsAttention': { en: 'Needs attention', vi: 'Cần chú ý' },

  // ---- Incident Detail ----
  'id.title': { en: 'Incident', vi: 'Sự cố' },
  'id.backAll': { en: '← All incidents', vi: '← Danh sách sự cố' },
  'id.detected': { en: 'Detected', vi: 'Phát hiện' },
  'id.findingsTitle': { en: 'Related findings ({n})', vi: 'Biến động liên quan ({n})' },
  'id.dirSub': { en: 'Directory {name}', vi: 'Thư mục {name}' },
  'id.openDiff': { en: 'Open diff viewer', vi: 'Mở Diff Viewer' },
  'id.thState': { en: 'State', vi: 'Loại' },
  'id.forgedTag': { en: 'modified time forged', vi: 'giả mạo thời gian sửa' },
  'id.actionCard': { en: 'Action', vi: 'Xử lý sự cố' },
  'id.ackBtn': { en: 'Acknowledge incident', vi: 'Tiếp nhận sự cố' },
  'id.ackToast': { en: 'Incident acknowledged', vi: 'Đã tiếp nhận sự cố' },
  'id.waitAck': { en: 'Waiting for a Security Administrator to acknowledge this incident.', vi: 'Đang chờ Quản trị viên Bảo mật tiếp nhận sự cố này.' },
  'id.resNotes': { en: 'Resolution notes', vi: 'Ghi chú khắc phục' },
  'id.resHint': { en: 'Describe what was found and what you did (restore from backup, rotate credentials, ...).', vi: 'Mô tả nguyên nhân và biện pháp khắc phục (khôi phục từ bản sao lưu, đổi khóa...).' },
  'id.resolveBtn': { en: 'Mark as resolved', vi: 'Đánh dấu đã xử lý' },
  'id.resolveToast': { en: 'Incident resolved', vi: 'Đã đánh dấu xử lý sự cố' },
  'id.investigating': { en: 'The administrator is investigating.', vi: 'Quản trị viên đang điều tra và xử lý.' },
  'id.auditComment': { en: 'Audit comment', vi: 'Nhận xét kiểm toán' },
  'id.optional': { en: 'Optional.', vi: 'Không bắt buộc.' },
  'id.closeBtn': { en: 'Close incident', vi: 'Đóng sự cố' },
  'id.closeToast': { en: 'Incident closed', vi: 'Đã đóng sự cố' },
  'id.waitClose': { en: 'Waiting for an Auditor to verify the resolution and close the incident. The administrator who resolved it cannot close it.', vi: 'Đang chờ Kiểm toán viên xác minh và đóng sự cố. Quản trị viên đã xử lý không thể tự đóng.' },
  'id.closedTitle': { en: 'This incident is closed', vi: 'Sự cố này đã được đóng' },
  'id.noAuditComment': { en: 'No audit comment.', vi: 'Không có nhận xét kiểm toán.' },
  'id.resNotesBy': { en: 'Resolution notes ({who})', vi: 'Ghi chú khắc phục ({who})' },
  'id.trailTitle': { en: 'Ledger trail', vi: 'Dấu vết trên sổ cái' },
  'id.trailSub': { en: 'Every step is a transaction endorsed by both organizations', vi: 'Mỗi bước đều là giao dịch được cả 2 tổ chức chứng thực' },
  'id.viaUser': { en: ' (via {user})', vi: ' (qua {user})' },
  'id.blockN': { en: 'block #{n}', vi: 'khối #{n}' },

  // ---- Attestation ----
  'att.title': { en: 'Attestation lookup', vi: 'Tra cứu chứng thực' },
  'att.subtitle': { en: 'Ask the ledger whether a fingerprint matches the baseline approved by the auditors.', vi: 'Truy vấn trực tiếp sổ cái xem dấu vân tay FTH có khớp với baseline đã được Kiểm toán viên duyệt hay không.' },
  'att.fthLabel': { en: 'File-tree hash (FTH) to verify', vi: 'Mã băm cây tệp (FTH) cần xác minh' },
  'att.fthHint': { en: "Leave empty to verify the directory's most recent scan.", vi: 'Để trống để xác minh kết quả quét gần nhất của thư mục.' },
  'att.fthPlaceholder': { en: '64 hexadecimal characters', vi: '64 ký tự thập lục phân (SHA-256)' },
  'att.verifyBtn': { en: 'Verify against the ledger', vi: 'Xác minh trên sổ cái' },
  'att.directNote': { en: 'The answer comes straight from the chaincode on the ledger, independent of the application database.', vi: 'Kết quả trả về trực tiếp từ chaincode trên sổ cái, độc lập với cơ sở dữ liệu ứng dụng.' },
  'att.okTitle': { en: 'Verified: the hash matches the approved baseline', vi: 'Xác thực thành công: mã băm khớp với baseline đã duyệt' },
  'att.failTitle': { en: 'Mismatch: the records may have been altered', vi: 'Không khớp: tài liệu có thể đã bị chỉnh sửa' },
  'att.checked': { en: 'Checked {source}.', vi: 'Đã kiểm tra {source}.' },
  'att.approvedBaseline': { en: 'Approved baseline', vi: 'Baseline đã duyệt' },
  'att.approvedBy': { en: 'Approved by', vi: 'Người duyệt' },
  'att.approvedAt': { en: 'Approved at', vi: 'Thời điểm duyệt' },
  'att.approvalTx': { en: 'Approval transaction', vi: 'Giao dịch phê duyệt' },
  'att.block': { en: 'Block', vi: 'Khối' },
  'att.expected': { en: 'Expected (ledger)', vi: 'Kỳ vọng (sổ cái)' },
  'att.provided': { en: 'Provided', vi: 'Giá trị cung cấp' },
  'att.firstDiff': { en: 'First difference', vi: 'Vị trí sai khác đầu tiên' },
  'att.charPos': { en: 'Character {n}', vi: 'Ký tự thứ {n}' },

  // ---- Ledger Explorer ----
  'led.title': { en: 'Ledger explorer', vi: 'Khám phá sổ cái' },
  'led.subtitle': { en: 'Channel {channel}: every change below is a transaction endorsed by both organizations.', vi: 'Kênh {channel}: mọi thay đổi bên dưới đều là giao dịch được cả hai tổ chức chứng thực.' },
  'led.height': { en: 'Chain height (blocks)', vi: 'Chiều cao chuỗi (khối)' },
  'led.txSeen': { en: 'Ledger transactions seen', vi: 'Giao dịch sổ cái đã ghi' },
  'led.orgs': { en: 'Organizations', vi: 'Tổ chức' },
  'led.channel': { en: 'Channel', vi: 'Kênh' },
  'led.simMode': { en: 'Simulated ledger (demo)', vi: 'Sổ cái giả lập (demo)' },
  'led.tabBlocks': { en: 'Blocks', vi: 'Các khối (Blocks)' },
  'led.tabHistory': { en: 'History by key', vi: 'Lịch sử theo khóa' },
  'led.findPlaceholder': { en: 'Find a transaction by ID', vi: 'Tìm giao dịch theo TxID' },
  'led.findBtn': { en: 'Find', vi: 'Tìm' },
  'led.blockLabel': { en: 'Block', vi: 'Khối' },
  'led.thBlock': { en: 'Block', vi: 'Khối' },
  'led.thTime': { en: 'Time', vi: 'Thời gian' },
  'led.thTxs': { en: 'Transactions', vi: 'Số giao dịch' },
  'led.thDataHash': { en: 'Data hash', vi: 'Băm dữ liệu' },
  'led.thPrevHash': { en: 'Previous hash', vi: 'Băm khối trước' },
  'led.txFallback': { en: 'transaction', vi: 'giao dịch' },
  'led.loadMore': { en: 'Load older blocks', vi: 'Tải các khối cũ hơn' },
  'led.keyPlaceholder': { en: 'e.g. base~DIR-0001~1', vi: 'vd: base~DIR-0001~1' },
  'led.showHistory': { en: 'Show history', vi: 'Xem lịch sử' },
  'led.keysHint': { en: 'Keys:', vi: 'Định dạng khóa:' },
  'led.noHistory': { en: 'No history for this key', vi: 'Không có lịch sử cho khóa này' },
  'led.versionN': { en: 'Version {n}', vi: 'Phiên bản {n}' },
  'led.storedVal': { en: 'Stored value', vi: 'Giá trị lưu trữ' },
  'led.txDrawer': { en: 'Transaction', vi: 'Chi tiết giao dịch' },
  'led.txId': { en: 'Transaction ID', vi: 'Mã giao dịch (TxID)' },
  'led.ccFn': { en: 'Chaincode function', vi: 'Hàm Chaincode' },
  'led.validation': { en: 'Validation', vi: 'Trạng thái hợp lệ' },
  'led.signedBy': { en: 'Signed by', vi: 'Danh tính ký' },
  'led.appUser': { en: 'Application user', vi: 'Người dùng ứng dụng' },
  'led.blockHash': { en: 'Block hash', vi: 'Mã băm khối' },
  'led.endorsements': { en: 'Endorsements (policy requires both organizations)', vi: 'Chữ ký chứng thực (yêu cầu cả 2 tổ chức)' },
  'led.eventsEmitted': { en: 'Chaincode events emitted', vi: 'Sự kiện Chaincode đã phát' },
  'led.noEvents': { en: 'This transaction emitted no events.', vi: 'Giao dịch này không phát sự kiện nào.' },

  // ---- Users ----
  'usr.title': { en: 'User management', vi: 'Quản lý người dùng' },
  'usr.subtitle': { en: 'Accounts for the web console. Each role signs ledger transactions with its own Fabric identity.', vi: 'Tài khoản đăng nhập giao diện web. Mỗi vai trò ký giao dịch sổ cái bằng danh tính Fabric tương ứng.' },
  'usr.addBtn': { en: 'Add user', vi: 'Thêm người dùng' },
  'usr.addTitle': { en: 'Add user', vi: 'Thêm người dùng mới' },
  'usr.createBtn': { en: 'Create user', vi: 'Tạo tài khoản' },
  'usr.createdToast': { en: 'User created', vi: 'Đã tạo người dùng' },
  'usr.pwHint': { en: 'At least 8 characters with letters and digits.', vi: 'Ít nhất 8 ký tự gồm chữ và số.' },
  'usr.pw0': { en: 'Very weak', vi: 'Rất yếu' },
  'usr.pw1': { en: 'Weak', vi: 'Yếu' },
  'usr.pw2': { en: 'Fair', vi: 'Trung bình' },
  'usr.pw3': { en: 'Good', vi: 'Khá' },
  'usr.pw4': { en: 'Strong', vi: 'Mạnh' },
  'usr.unameHint': { en: '3-50 characters: lowercase letters, digits, dot, dash, underscore', vi: '3-50 ký tự: chữ thường, số, dấu chấm, gạch ngang, gạch dưới' },
  'usr.fullName': { en: 'Full name', vi: 'Họ và tên' },
  'usr.role': { en: 'Role', vi: 'Vai trò' },
  'usr.adminDesc': { en: 'Manages directories, proposes baselines, handles incidents', vi: 'Quản lý thư mục, đề xuất baseline, xử lý sự cố' },
  'usr.auditorDesc': { en: 'Approves baselines, audits and closes incidents', vi: 'Duyệt baseline, kiểm toán và đóng sự cố' },
  'usr.resetTitle': { en: 'Reset password for {username}', vi: 'Đặt lại mật khẩu cho {username}' },
  'usr.newPw': { en: 'New password', vi: 'Mật khẩu mới' },
  'usr.setPwBtn': { en: 'Set new password', vi: 'Cập nhật mật khẩu' },
  'usr.pwUpdated': { en: 'Password updated', vi: 'Đã đổi mật khẩu' },
  'usr.updateFail': { en: 'Could not update user', vi: 'Không thể cập nhật người dùng' },
  'usr.thUser': { en: 'User', vi: 'Người dùng' },
  'usr.thOrg': { en: 'Organization', vi: 'Tổ chức' },
  'usr.thActive': { en: 'Active', vi: 'Hoạt động' },
  'usr.thLastLogin': { en: 'Last sign-in', vi: 'Đăng nhập gần nhất' },
  'usr.you': { en: '(you)', vi: '(bạn)' },
  'usr.enabledToast': { en: 'User enabled', vi: 'Đã mở khóa tài khoản' },
  'usr.lockedToast': { en: 'User locked', vi: 'Đã khóa tài khoản' },
  'usr.resetPwBtn': { en: 'Reset password', vi: 'Đổi mật khẩu' },
  'usr.roleChanged': { en: 'Role changed', vi: 'Đã đổi vai trò' },
  'usr.makeAuditor': { en: 'Make auditor', vi: 'Chuyển Auditor' },
  'usr.makeAdmin': { en: 'Make admin', vi: 'Chuyển Admin' },
  'usr.serviceAccount': { en: 'Service account', vi: 'Tài khoản dịch vụ' },
  'usr.scannerDesc': { en: 'Writes scan results to the ledger. It cannot sign in to this console.', vi: 'Ghi kết quả quét lên sổ cái. Không thể đăng nhập vào giao diện web.' },
  'usr.matrixTitle': { en: 'Permission matrix', vi: 'Ma trận phân quyền' },
  'usr.capability': { en: 'Capability', vi: 'Chức năng' },
  'usr.cap1': { en: 'Create and edit monitored directories', vi: 'Tạo và chỉnh sửa thư mục giám sát' },
  'usr.cap2': { en: 'Propose a baseline', vi: 'Đề xuất baseline' },
  'usr.cap3': { en: 'Approve or reject a baseline', vi: 'Phê duyệt hoặc từ chối baseline' },
  'usr.cap4': { en: 'Run a scan on demand', vi: 'Chạy quét theo yêu cầu' },
  'usr.cap5': { en: 'Acknowledge and resolve incidents', vi: 'Tiếp nhận và khắc phục sự cố' },
  'usr.cap6': { en: 'Close incidents', vi: 'Đóng sự cố' },
  'usr.cap7': { en: 'Verify attestations and browse the ledger', vi: 'Tra cứu chứng thực và xem sổ cái' },
  'usr.cap8': { en: 'Export PDF / CSV reports', vi: 'Xuất báo cáo PDF / CSV' },
  'usr.cap9': { en: 'Manage users', vi: 'Quản lý người dùng' },
  'usr.capScan': { en: 'Write scan results to the ledger', vi: 'Ghi kết quả quét lên sổ cái' },
  'usr.matrixNote': { en: "The same rules are enforced again inside the chaincode using each identity's certificate, so they hold even if this console is bypassed.", vi: 'Các quy tắc phân quyền tương tự cũng được ép lại trong chaincode dựa trên chứng chỉ số của từng danh tính, nên vẫn có hiệu lực ngay cả khi API web bị vượt qua.' },

  // ---- Common Error Code Translations (VI mode) ----
  'err.FORBIDDEN_ROLE': { en: '', vi: 'Vai trò hiện tại không có quyền thực hiện thao tác này.' },
  'err.FORBIDDEN_SAME_ORG': { en: '', vi: 'Quy tắc hai người: không thể phê duyệt yêu cầu từ cùng tổ chức.' },
  'err.FABRIC_UNAVAILABLE': { en: '', vi: 'Mạng Hyperledger Fabric tạm thời không kết nối được.' },
  'err.NOT_FOUND': { en: '', vi: 'Không tìm thấy dữ liệu được yêu cầu.' },
  'err.INVALID_STATE': { en: '', vi: 'Trạng thái hiện tại không hợp lệ cho thao tác này.' },
  'err.NETWORK': { en: '', vi: 'Không thể kết nối tới máy chủ Backend. Kiểm tra xem backend đã chạy chưa.' }
};

const I18nCtx = createContext(null);

function interpolate(str, vars) {
  if (!vars) return str;
  return str.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : ''));
}

export function I18nProvider({ children }) {
  const [lang, setLangState] = useState(initialLang);

  const setLang = useCallback((next) => {
    const normalized = next === 'vi' ? 'vi' : 'en';
    setLangState(normalized);
    try { localStorage.setItem(STORAGE_KEY, normalized); } catch { /* ignore */ }
  }, []);

  const toggle = useCallback(() => setLang(lang === 'en' ? 'vi' : 'en'), [lang, setLang]);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const t = useCallback((key, vars) => {
    const entry = DICT[key];
    if (!entry) return key;
    return interpolate(entry[lang] ?? entry.en ?? key, vars);
  }, [lang]);

  const dtf = useMemo(() => new Intl.DateTimeFormat(lang === 'vi' ? 'vi-VN' : 'en-GB', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false
  }), [lang]);
  const tf = useMemo(() => new Intl.DateTimeFormat(lang === 'vi' ? 'vi-VN' : 'en-GB', {
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  }), [lang]);

  const fmtDate = useCallback((iso) => (iso ? dtf.format(new Date(iso)) : '—'), [dtf]);
  const fmtTime = useCallback((iso) => (iso ? tf.format(new Date(iso)) : '—'), [tf]);

  const ago = useCallback((iso) => {
    if (!iso) return '—';
    const s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    if (s < 10) return t('time.justNow');
    if (s < 60) return t('time.secAgo', { n: s });
    if (s < 3600) return t('time.minAgo', { n: Math.floor(s / 60) });
    if (s < 86400) return t('time.hourAgo', { n: Math.floor(s / 3600) });
    return t('time.dayAgo', { n: Math.floor(s / 86400) });
  }, [t]);

  const cronText = useCallback((c) => {
    const m = /^\*\/(\d+) \* \* \* \*$/.exec(c || '');
    if (m) return m[1] === '1' ? t('cron.everyMin') : t('cron.everyNMin', { n: m[1] });
    if (c === '0 * * * *') return t('cron.everyHour');
    if (/^\d+ \d+ \* \* \*$/.test(c || '')) {
      const [mi, h] = c.split(' ');
      return t('cron.dailyAt', { time: `${h.padStart(2, '0')}:${mi.padStart(2, '0')}` });
    }
    return t('cron.custom');
  }, [t]);

  const errText = useCallback((err) => {
    if (!err) return t('common.unknownError');
    if (lang === 'vi') {
      if (err.details?.rawMessage) return err.details.rawMessage;
      const codeKey = err.code && DICT[`err.${err.code}`];
      if (codeKey && codeKey.vi) return `${codeKey.vi} (${err.message})`;
    }
    return err.message || t('common.unknownError');
  }, [lang, t]);

  const value = useMemo(() => ({
    lang, setLang, toggle, t, fmtDate, fmtTime, ago, cronText, errText,
    roleLabel: (r) => DICT[`role.${r}`]?.[lang] || r,
    orgLabel: (r) => DICT[`org.${r}`]?.[lang] || r,
    tagLabel: (k) => DICT[`tag.${k}`]?.[lang] || k
  }), [lang, setLang, toggle, t, fmtDate, fmtTime, ago, cronText, errText]);

  return <I18nCtx.Provider value={value}>{children}</I18nCtx.Provider>;
}

export const useI18n = () => useContext(I18nCtx);

export function LangSwitch({ className = '' }) {
  const { lang, setLang, t } = useI18n();
  return (
    <div role="group" aria-label={t('shell.langLabel')} className={`inline-flex items-center rounded-md border border-border bg-surface-subtle p-0.5 text-xs font-semibold ${className}`}>
      {['en', 'vi'].map((code) => (
        <button key={code} type="button" onClick={() => setLang(code)} aria-pressed={lang === code}
          className={`px-2 py-1 rounded transition-colors ${lang === code ? 'bg-primary text-on-primary shadow-sm' : 'text-on-surface-muted hover:text-on-surface'}`}>
          {code.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
