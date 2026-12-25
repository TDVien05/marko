# Backlog

Lập ngày 25/12/2026 sau khi đọc SPEC, ARCHITECTURE, code và dùng thử app như admin, member, khách (1440px và 375px).

- **P0**: hỏng, mất dữ liệu, bảo mật.
- **P1**: thiếu thì luồng chính (upload, mời, đọc, góp ý, sửa theo góp ý, upload lại) không trọn vẹn.
- **P2**: có thì tốt. Chỉ ghi lại, chưa làm.

Mức ở đây theo ba định nghĩa trên, nên có thể khác cột "Ưu tiên" trong SPEC (ở đó P1 nghĩa là "làm ngay sau MVP").

## P0

### B01. Không sửa, xoá được comment trên điện thoại
- **Trạng thái:** xong, vòng 1.
- **Hiện tại:** ở 375px, bấm nút "..." của comment thì khung thread đóng ngay, menu không mở. Click nổi bọt lên thẻ thread, thẻ gọi "cuộn tới đoạn" và đóng khung.
- **Vì sao cần:** người dùng điện thoại không sửa được lỗi gõ và không xoá được comment lỡ gửi.
- **Nghiệm thu:** ở 375px mở được menu, sửa rồi lưu, xoá rồi xác nhận, khung thread vẫn mở. Bấm vào đoạn trích vẫn cuộn tới đoạn.

### B02. Mất nội dung khi đang sửa comment
- **Trạng thái:** xong, vòng 1.
- **Hiện tại:** nội dung đang sửa chỉ nằm trong state. Đổi tab "Đang mở / Đã resolve", đóng khung thread, hết phiên hoặc tải lại trang là mất. SPEC mục 11 hứa giữ bản nháp.
- **Vì sao cần:** người góp ý dài phải gõ lại từ đầu.
- **Nghiệm thu:** đổi tab, đóng mở khung thread hoặc tải lại trang thì nội dung đang sửa còn nguyên. Lưu hoặc Huỷ thì bản nháp mất. Mở sửa khi không có nháp thì lấy nội dung và mention mới nhất từ server.

### B34. Vài file Markdown nhỏ làm treo server
- **Trạng thái:** xong, vòng 4.
- **Hiện tại:** 78 KB toàn `# a` tốn 48 giây CPU (dò số hậu tố từ đầu cho mỗi heading trùng tên). Vài mẫu khác (`*a_ `, `[a](b`, bảng 5.000 cột) cũng tốn 20–60 giây. Render không có hạn thời gian, không giới hạn số lượt song song, và mỗi lần mở tài liệu lại render lại.
- **Vì sao cần:** ai có email cũng tạo được project và upload, nên một người làm cả nhóm không dùng được Marko. File thật cũng dính: nhật ký có hàng nghìn mục trùng tên.
- **Nghiệm thu:** 2 MB toàn `# a` đọc được, khoảng 3 giây (đo 2,0–3,2 giây trên máy dev khi rảnh). Các mẫu còn lại xong hoặc bị từ chối bằng lỗi 400 dễ hiểu trong hạn 2 giây + 6 µs mỗi byte (2 MB: 14,6 giây; hạn cứng 2 giây sẽ chặn nhầm file 2 MB bình thường trên máy yếu). 20 upload loại này cùng lúc thì `GET /api/projects` của người khác vẫn dưới 500 ms.

## P1

### B03. Báo "Đã gửi lại lời mời" cả khi gửi lỗi
- **Trạng thái:** xong, vòng 1.
- **Vì sao cần:** admin tưởng người kia đã nhận email và ngồi chờ.
- **Nghiệm thu:** server trả `sendFailed: true` thì hiện lỗi, không hiện thành công.

### B04. Mời nhiều người khi máy chủ email chậm thì cả yêu cầu lỗi 500
- **Trạng thái:** xong, vòng 1.
- **Hiện tại:** hạn 40 giây dùng chung cho gửi email lẫn ghi database. Hết hạn thì trả 500 dù một phần lời mời đã gửi.
- **Vì sao cần:** SPEC INV-2 yêu cầu báo riêng từng email.
- **Nghiệm thu:** hết hạn gửi thì các email còn lại được lưu với trạng thái `send_failed`, response vẫn 200 và đủ kết quả.

### B05. Một người có thể khoá đăng nhập qua email của mọi người
- **Trạng thái:** xong, vòng 1.
- **Hiện tại:** production đi qua Vercel nên backend thấy một nhóm IP chung. Quá 30 link mỗi giờ thì mọi người dùng nhận 429.
- **Vì sao cần:** không đăng nhập được thì không làm được gì khác.
- **Nghiệm thu:** hai người dùng sau cùng proxy có bộ đếm riêng. Giả header không vượt được giới hạn theo IP kết nối và giới hạn 5 lần/giờ mỗi email.

### B06. Không đổi được tên hiển thị
- **Trạng thái:** xong, vòng 2.
- **Vì sao cần:** tên nhập một lần lúc đăng nhập đầu. Gõ sai thì sai mãi, trong khi tên là cách nhóm nhận ra ai góp ý và là chữ dùng để @mention.
- **Nghiệm thu:** trang tài khoản đổi được tên 1–100 ký tự. Tên mới hiện ở comment cũ, danh sách thành viên và menu.

### B07. Không tự xoá được tài khoản (SPEC AUTH-6)
- **Trạng thái:** xong, vòng 2.
- **Vì sao cần:** trang quyền riêng tư hứa quyền xoá, hiện phải gửi email và người vận hành sửa database bằng tay.
- **Nghiệm thu:** gõ lại email để xác nhận. Xoá tài khoản, phiên, membership, mention, thông báo và lời mời gửi tới email đó. Comment còn lại hiện "Người dùng đã xoá". Là admin cuối cùng của project còn người khác thì bị chặn và chỉ ra project nào. Project chỉ có một mình bị xoá theo, có cảnh báo trước.

### B08. Người được mời đăng nhập mà không thấy lời mời
- **Trạng thái:** xong, vòng 2.
- **Hiện tại:** chỉ vào được bằng link trong email. Email vào thư rác hoặc gửi lỗi thì người đó thấy trang trống.
- **Vì sao cần:** luồng mời đứt ở bước đầu tiên của thành viên mới.
- **Nghiệm thu:** trang danh sách project hiện lời mời còn hạn gửi tới đúng email của tài khoản, kèm nút "Tham gia". Người khác không thấy và không nhận được (404).

### B09. Sửa nhẹ đoạn văn là comment mất vị trí (SPEC 6.4)
- **Trạng thái:** xong, vòng 3.
- **Hiện tại:** chỉ tìm đúng nguyên văn. Tác giả sửa một chữ theo góp ý là thread thành "Đoạn gốc đã thay đổi".
- **Vì sao cần:** sửa theo góp ý rồi upload lại là vòng lặp chính của sản phẩm.
- **Nghiệm thu:** sửa vài chữ trong đoạn thì thread vẫn đúng đoạn đó. Đoạn bị xoá hẳn, hoặc có hai chỗ giống nhau như nhau, thì vẫn là orphan. Tìm 500 thread trong tài liệu 2 MB không làm treo trang.

### B10. Không có hộp thông báo, mỗi comment là một email (SPEC NOTI-5)
- **Trạng thái:** xong, vòng 2.
- **Hiện tại:** 8 góp ý liên tiếp gửi 8 email cho cùng một người. Tắt email thì không còn cách nào biết có góp ý mới.
- **Vì sao cần:** nhiều email làm người ta tắt thông báo, và gói gửi email miễn phí có hạn mức theo ngày.
- **Nghiệm thu:** chuông trên thanh đầu hiện số chưa đọc và danh sách mới nhất, bấm vào tới đúng thread. Các thông báo gần nhau của cùng tài liệu được gộp vào một email. Tắt email thì vẫn có trong hộp. Đọc trước khi email được gửi thì không gửi nữa. Server khởi động lại không làm mất email đang chờ.

### B11. Người đã góp ý không biết có version mới
- **Trạng thái:** xong, vòng 2.
- **Vì sao cần:** người góp ý cần quay lại xem bản đã sửa để resolve hoặc góp ý tiếp.
- **Nghiệm thu:** upload version mới thì những người từng comment trong tài liệu nhận thông báo trong app và email (nếu bật), trừ người upload.

### B12. Tài liệu Markdown có ảnh cục bộ thì mất ảnh (SPEC DOC-9)
- **Trạng thái:** xong, vòng 3.
- **Vì sao cần:** `![](images/so-do.png)` là cách viết phổ biến nhất. Không có ảnh thì không đọc và không góp ý được phần đó.
- **Nghiệm thu:** admin chọn ảnh kèm file `.md` hoặc `.html`, hoặc bổ sung ảnh còn thiếu sau. Ảnh PNG, JPEG, GIF, WebP hiện đúng chỗ. Version mới dùng lại ảnh cũ nếu không upload bản thay. Chỉ thành viên đọc được ảnh. SVG và file giả đuôi bị từ chối. CSP và sandbox của iframe không đổi.

### B13. Chưa có cách sao lưu production chạy được
- **Trạng thái:** xong, vòng 3.
- **Hiện tại:** README chỉ ghi "chạy `pg_dump` hằng ngày".
- **Vì sao cần:** hỏng database là mất toàn bộ tài liệu và góp ý. SPEC mục 10 yêu cầu sao lưu hằng ngày, giữ 7 ngày, có thử khôi phục.
- **Nghiệm thu:** một lệnh sao lưu từ `DATABASE_URL`, giữ 7 bản, và một lệnh khôi phục thử vào database tạm rồi đối chiếu số dòng. Đã chạy thử với database dev.

### B35. Sửa đúng câu được góp ý thì comment nhảy sang mục khác có câu giống hệt
- **Trạng thái:** xong, vòng 4.
- **Hiện tại:** còn một chỗ nguyên văn ở nơi khác là lấy chỗ đó, không so với đoạn đã sửa tại chỗ cũ. Hay gặp ở bảng và mục viết theo mẫu.
- **Vì sao cần:** người góp ý thấy comment nằm ở mục khác với câu vẫn "sai" và tưởng chưa ai sửa. Trái với nguyên tắc "thà báo mất vị trí còn hơn gắn sai chỗ".
- **Nghiệm thu:** câu lặp ở hai hoặc ba mục, sửa một mục thì comment ở mục đó trỏ đúng đoạn đã sửa hoặc báo mất vị trí. Ô bảng "Xong" đổi thành "Đang làm" khi dòng khác cũng "Xong" cũng vậy. Chèn đoạn ở đầu file vẫn giữ đúng vị trí.

### B36. Tắt server đúng lúc thì mất email thông báo đang chờ
- **Trạng thái:** xong, vòng 4.
- **Hiện tại:** lúc tắt, server nhận hết email đang chờ rồi mới gửi. Railway mặc định không chờ, nên bị tắt giữa chừng là mất email.
- **Vì sao cần:** mỗi lần deploy có thể mất thông báo. Trái nghiệm thu của B10.
- **Nghiệm thu:** server bị tắt ngay sau khi có comment thì server mới vẫn gửi đúng một email.

### B37. Một số file HTML hợp lệ bị báo lỗi 500
- **Trạng thái:** xong, vòng 4.
- **Hiện tại:** SVG có `<link>` hoặc `<source>` chứa chữ, hoặc thẻ lồng sâu hơn 512 cấp, thì upload báo lỗi máy chủ.
- **Vì sao cần:** người dùng không biết file sai ở đâu và không upload được.
- **Nghiệm thu:** các file đó đọc được, hoặc bị từ chối với lỗi 400 nói rõ lý do.

### B38. Mất chữ đang gõ khi gửi trả lời hoặc sửa cài đặt project
- **Trạng thái:** xong, vòng 4.
- **Hiện tại:** chữ gõ thêm trong lúc trả lời đang gửi bị xoá khi gửi xong. Tên và mô tả project đang gõ bị thay bằng dữ liệu cũ khi có người vừa comment.
- **Vì sao cần:** người dùng phải gõ lại mà không biết vì sao mất.
- **Nghiệm thu:** gõ thêm trong lúc gửi không mất chữ (ô soạn khoá lại, hoặc giữ phần mới). Đang sửa cài đặt mà project có hoạt động mới thì chữ đang gõ còn nguyên.

### B44. Mở link mời bằng tài khoản đã là thành viên thì vào thẳng project, lời mời vẫn "Đang chờ"
- **Trạng thái:** xong, vòng 5.
- **Hiện tại:** người dùng báo. Trình duyệt đang đăng nhập bằng tài khoản khác đã ở trong project (thường là admin vừa mời) thì link "Xem lời mời" bỏ qua bước xác nhận và không ghi nhận gì. Người nhận cũng không từ chối được (gộp B41).
- **Vì sao cần:** người mở link tưởng đã tham gia, còn admin thấy lời mời chờ mãi.
- **Nghiệm thu:** link luôn hiện bước chọn hoặc báo sai tài khoản khi lời mời còn chờ. Người nhận chọn được "Tham gia" hoặc "Từ chối", ở link email và ở trang chủ. Admin thấy "Đã từ chối"; người tham gia rời danh sách lời mời và hiện ở danh sách thành viên trong khoảng 15 giây, không cần tải lại trang.

### B45. File Markdown mở đầu bằng đường kẻ `---` bị mất phần đầu mà không báo
- **Mức:** P1. **Trạng thái:** xong, vòng 6.
- **Hiện tại:** mọi thứ từ `---` đầu file tới `---` kế tiếp bị coi là frontmatter và bỏ đi, kể cả khi đó là nội dung.
- **Vì sao cần:** admin thấy "Đã upload", còn người đọc góp ý trên tài liệu thiếu mà không biết.
- **Nghiệm thu:** file như vậy hiện đủ nội dung và lấy tiêu đề từ H1. Frontmatter thật (`title: ...`) vẫn bị ẩn và vẫn cho tiêu đề.

### B46. Trong tài liệu có mục lặp, sửa dòng bên cạnh thì comment nhảy sang mục khác
- **Mức:** P1. **Trạng thái:** xong, vòng 6.
- **Hiện tại:** B35 mới xử lý trường hợp sửa đúng câu được góp ý. Sửa dòng ngay trước, thêm dòng ngay sau hoặc xoá câu đó thì comment vẫn nhảy sang câu giống hệt ở mục khác, không có nhãn.
- **Vì sao cần:** người đọc sửa nhầm mục vì tin vào vùng tô.
- **Nghiệm thu:** ba trường hợp trên trỏ đúng mục cũ hoặc báo mất vị trí. Văn xuôi thường không bị mất vị trí nhiều hơn trước. Tài liệu có mục lặp chấp nhận mất vị trí nhiều hơn (B57). Đoạn được chuyển chỗ thì comment đi theo.

### B47. Hai tab dùng chung bản nháp: app báo đã gửi nhưng comment không được lưu
- **Mức:** P0 (mất nội dung). **Trạng thái:** xong, vòng 6.
- **Hiện tại:** hai tab mở cùng bản nháp dùng chung ID. Gửi ở tab này rồi sửa và gửi nội dung khác ở tab kia thì server coi là gửi lại và trả comment cũ.
- **Vì sao cần:** người viết tưởng góp ý đã tới nhóm.
- **Nghiệm thu:** cả hai nội dung đều được lưu, với comment mới lẫn trả lời. Gửi lại sau lỗi mạng vẫn không tạo trùng.

### B58. Thêm mục mới cùng mẫu lên đầu thì comment ở tiêu đề mục cũ nhảy sang mục mới
- **Mức:** P1. **Trạng thái:** xong, vòng 7.
- **Hiện tại:** báo cáo tuần, biên bản họp hoặc bảng có mục mới chèn ngay phía trên thì comment ở "Tuần 12" chuyển sang "Tuần 13", dù "Tuần 12" còn nguyên.
- **Vì sao cần:** thêm mục mới lên đầu là cách cập nhật thường gặp, và người đọc sẽ sửa nhầm mục.
- **Nghiệm thu:** báo cáo tuần, biên bản họp và bảng trỏ đúng câu gốc hoặc báo mất vị trí, không trỏ sang mục mới. Test B35 và B46 vẫn đạt.

## P2 (chỉ ghi lại)

| ID | Mục | Lý do để sau |
|---|---|---|
| B20 | Dark mode (VIEW-8) | Đọc và góp ý vẫn đủ |
| B21 | Mermaid, KaTeX (VIEW-9) | Mã nguồn vẫn đọc được trong code block. Cần nới CSP hoặc render phía server |
| B22 | Emoji reaction (CMT-14) | Trả lời ngắn thay được |
| B23 | So sánh hai version (DOC-10) | Thông báo version mới (B11) đủ để biết cần xem lại |
| B24 | Tìm, lọc tài liệu trong danh sách | Danh sách hiện hết nên tìm bằng trình duyệt được |
| B25 | Upload version mới, đổi tên ngay trong trang đọc | Làm được ở danh sách tài liệu |
| B26 | Lọc thread theo người, theo mention | Hộp thông báo dẫn tới đúng thread |
| B27 | Báo khi thread mình tham gia được resolve | Trạng thái thấy được khi mở tài liệu |
| B28 | Xuất góp ý ra file | Chưa thuộc luồng chính |
| B29 | Đăng xuất mọi thiết bị | Đăng xuất từng thiết bị vẫn được |
| B30 | Xoá bản nháp khỏi trình duyệt khi bấm Đăng xuất | Bản nháp tách theo người dùng |
| B31 | Chạy kiểm tra tự động trên GitHub | Đang chạy bằng tay trước khi merge |
| B32 | Người bị xoá khỏi project khi đang đọc thấy "Tài liệu đã bị xoá" | Chỉ là câu chữ, quyền vẫn đúng |
| B33 | Header `List-Unsubscribe` trong email thông báo | Đã tắt được trong cài đặt project |
| B39 | Chọn "Version N (mới nhất)" trong ô chọn không có tác dụng khi version đó vừa lên | Nút "Tải lại" ngay bên cạnh dùng được |
| B40 | API lỗi vài giây lúc quay lại tab thì trang đọc hiện trang lỗi | Bấm "Thử lại" là được, bản nháp còn |
| B42 | Hạn mức tổng dung lượng ảnh theo người dùng | Đã có giới hạn theo giờ và theo tài liệu |
| B43 | Thành viên cố ý tạo comment làm việc tìm vị trí chậm khoảng 0,8 giây mỗi comment | Chỉ thành viên được mời làm được, admin xoá được |
| B48 | Link tới tiêu đề có dấu `_` (`#snake_case`) không cuộn tới | Mục lục vẫn dùng được |
| B49 | Trên điện thoại, bấm "Tải lại" thì khung thread mở lại và che tài liệu | Đóng khung là đọc tiếp được |
| B50 | HTML đổi chữ bằng script làm thẻ thread chuyển nhóm, đóng hộp thoại xoá đang mở | Ít gặp, bấm lại được |
| B51 | URL kết thúc bằng `)` bị cắt trong comment | Chép tay được |
| B52 | Sửa comment có `@Tên cũ` sau khi người đó đổi tên thì mất mention | Lần nhắc đầu đã gửi |
| B53 | Đăng xuất lúc mất mạng: giao diện báo đã ra nhưng phiên còn | Tải lại trang sẽ thấy vẫn đăng nhập |
| B54 | Một lần render quá hạn chặn version đó 10 phút | Bảo vệ máy chủ, tự hết |
| B55 | Đang gõ trả lời mà người khác xoá thread thì ô soạn biến mất | Thread không còn để trả lời |
| B56 | File gần 2 MB trên mạng rất chậm có thể chạm giới hạn đọc 30 giây (chưa thử) | Thử lại trên mạng tốt hơn |
| B57 | Tài liệu có các mục giống hệt nhau: chèn đoạn ở đầu file làm khoảng 31% comment ở câu lặp báo mất vị trí (trước B46 là 7%, đo trên tài liệu giả lập). Sửa đúng câu có bản sao y hệt ở mục khác thì khoảng 59% báo mất vị trí (trước B58 là 5%) | Cố ý: thà mất vị trí còn hơn sai mục. Comment vẫn còn trong danh sách kèm câu trích |
| B59 | Frontmatter có khoá chứa dấu cách hoặc tiếng Việt (`date created:`, `tiêu đề:`) hiện ra như nội dung | Không mất chữ, admin đổi được tiêu đề |
| B60 | Khối `Deadline: …` viết sát giữa hai dòng `---` đầu file vẫn bị ẩn | Trùng dạng với frontmatter thật, không phân biệt được |
| B61 | Gửi comment lúc mất mạng chỉ thấy đang gửi, không báo mất mạng | Có mạng lại thì tự gửi đúng một lần |
| B62 | Vừa sửa tiêu đề được góp ý vừa thêm mục mới cùng mẫu lên đầu trong một lần upload thì comment vẫn nhảy sang mục mới (`fuzzy` không qua luật B58) | Cần hai việc cùng lúc ở mục trên cùng. Nên làm trước các mục P2 khác |
| B63 | Xoá thread đang mở rồi gửi comment mới thì hiện nhầm "Không tìm thấy thread này" | Comment vẫn được lưu |
| B64 | Comment vừa gửi có thể biến mất khoảng 12 giây nếu lượt tải thread trước đó về muộn | Dữ liệu đã lưu, tự hiện lại |
| B65 | Xoá câu được góp ý mà câu y hệt còn ở mục khác thì đôi khi comment nhảy sang đó (1–8% trên tài liệu giả lập) | Không phân biệt được với đoạn được chuyển chỗ |
