import { TextLink } from "@/components/TextLink"
import { ContactLink } from "../components/LegalLinks"
import { LegalPage, Section } from "../components/LegalPage"

// Nội dung phải khớp với dữ liệu app thật sự lưu. Đổi cách lưu hoặc gửi dữ liệu thì sửa trang này và ngày cập nhật.
export function PrivacyPage() {
  return (
    <LegalPage title="Chính sách quyền riêng tư" updated="25/12/2026">
      <p className="mt-6">
        Trang này cho biết Marko thu thập dữ liệu gì, dùng để làm gì và bạn có thể yêu cầu những gì. Mọi câu hỏi xin gửi tới <ContactLink />.
      </p>

      <Section title="1. Dữ liệu Marko lưu">
        <ul>
          <li><strong>Tài khoản:</strong> email, tên hiển thị và đường dẫn ảnh đại diện nếu bạn đăng nhập bằng Google. Marko không có mật khẩu.</li>
          <li><strong>Nội dung:</strong> project, tài liệu, ảnh kèm theo và các version bạn upload, comment, lượt nhắc tên, thời điểm tạo và sửa.</li>
          <li><strong>Thông báo:</strong> ai đã nhắc bạn, trả lời hoặc upload version mới, trên tài liệu nào, cùng trạng thái bạn đã đọc hay chưa. Đoạn trích đầu comment được hiện lại trong thông báo và email.</li>
          <li><strong>Lời mời:</strong> email của người được mời, vai trò và người mời, kể cả khi người đó chưa có tài khoản.</li>
          <li><strong>Chia sẻ tài liệu:</strong> email của người được mời xem một tài liệu, vai trò và người mời, kể cả khi người đó chưa có tài khoản. Khi bật “Bất kỳ ai có đường liên kết”, ai có link đều thấy nội dung tài liệu, kể cả người chưa đăng nhập.</li>
          <li><strong>Phiên đăng nhập:</strong> mã phiên và mã trong link đăng nhập, chỉ lưu dưới dạng đã băm.</li>
          <li><strong>Địa chỉ IP:</strong> dùng trong bộ nhớ tạm khoảng một giờ khi bạn yêu cầu link đăng nhập hoặc khi khách mở tài liệu công khai, để chống gửi quá nhiều. Marko không lưu IP vào database. Nhà cung cấp hạ tầng có thể ghi nhật ký kết nối riêng.</li>
        </ul>
      </Section>

      <Section title="2. Dữ liệu từ Google">
        <p>Khi bạn chọn “Tiếp tục với Google”, Marko nhận tên, email, trạng thái xác minh email và ảnh đại diện. Marko chỉ dùng chúng để đăng nhập, tạo tài khoản và hiển thị bạn với thành viên cùng project.</p>
        <p>Marko không xin quyền truy cập Gmail, Google Drive, danh bạ hay lịch. Marko không bán dữ liệu này, không dùng cho quảng cáo và không dùng để huấn luyện mô hình AI.</p>
      </Section>

      <Section title="3. Ai xem được dữ liệu của bạn">
        <ul>
          <li><strong>Thành viên cùng project</strong> thấy tên, email, ảnh đại diện, tài liệu và comment của bạn trong project đó.</li>
          <li><strong>Người có quyền bình luận</strong> trên một tài liệu thấy tên và ảnh đại diện của những người đã bình luận ở đó.</li>
          <li><strong>Người vận hành Marko</strong> có thể truy cập database khi cần vận hành, sửa lỗi hoặc xử lý yêu cầu của bạn.</li>
          <li><strong>Railway</strong> cung cấp máy chủ và database.</li>
          <li><strong>Resend</strong> gửi email đăng nhập, lời mời và thông báo. Email thông báo có thể chứa nội dung comment và đoạn văn được trích.</li>
          <li><strong>Google</strong> xử lý bước đăng nhập nếu bạn chọn cách này.</li>
        </ul>
        <p>Các nhà cung cấp này có thể xử lý dữ liệu ngoài Việt Nam. Marko không bán dữ liệu cá nhân. Marko có thể phải cung cấp dữ liệu khi pháp luật yêu cầu.</p>
        <p>Tài liệu có thể chứa ảnh đặt ở trang web khác. Khi bạn mở tài liệu, trình duyệt tải ảnh từ trang đó, nên trang đó có thể thấy địa chỉ IP của bạn. Ảnh đại diện Google cũng được tải từ máy chủ của Google.</p>
      </Section>

      <Section title="4. Cookie và lưu trữ trên trình duyệt">
        <ul>
          <li><strong>marko_session:</strong> giữ bạn đăng nhập, hết hạn sau 30 ngày không dùng.</li>
          <li><strong>marko_oauth:</strong> bảo vệ bước đăng nhập Google, hết hạn sau 10 phút.</li>
          <li><strong>Bản nháp comment</strong> nằm trong bộ nhớ của trình duyệt cho đến khi bạn gửi hoặc xóa nó.</li>
          <li><strong>Bản nháp khi sửa tài liệu</strong> chứa toàn bộ nội dung tài liệu, nằm trong bộ nhớ của trình duyệt cho đến khi bạn lưu hoặc bỏ nó. Đăng xuất không xóa bản nháp, nên hãy bỏ nháp trước khi rời máy dùng chung.</li>
          <li><strong>Trạng thái thu gọn của thanh điều hướng</strong> cũng nằm trong bộ nhớ của trình duyệt.</li>
        </ul>
        <p>Marko không dùng cookie quảng cáo hay công cụ theo dõi.</p>
      </Section>

      <Section title="5. Lưu trong bao lâu">
        <ul>
          <li>Tài khoản được giữ cho đến khi bạn tự xóa ở trang Tài khoản.</li>
          <li>Thông báo trong app được giữ 90 ngày.</li>
          <li>Tài liệu và comment được giữ cho đến khi bị xóa. Khi quản trị viên xóa tài liệu hoặc project, mọi version và comment bên trong cũng bị xóa.</li>
          <li>Khi bạn xóa một comment, nội dung của nó bị xóa khỏi database. Email thông báo đã gửi thì không thu hồi được.</li>
          <li>Khi bạn rời project, comment của bạn vẫn ở lại project đó.</li>
          <li>Link đăng nhập hết hạn sau 15 phút, lời mời hết hạn sau 7 ngày. Email của lời mời được giữ cho đến khi lời mời bị thu hồi, project bị xóa hoặc người nhận xóa tài khoản. Khi bạn xóa tài khoản, mọi lời mời và quyền chia sẻ tài liệu gửi tới email của bạn cũng bị xóa.</li>
        </ul>
        <p>Bản sao lưu, nếu có, có thể còn giữ dữ liệu đã xóa thêm một thời gian.</p>
      </Section>

      <Section title="6. Quyền của bạn">
        <p>Bạn có thể tự đổi tên hiển thị và xóa tài khoản ở trang Tài khoản. Project chỉ có mình bạn là thành viên sẽ bị xóa theo, kèm mọi tài liệu và comment trong đó. Nếu bạn là admin duy nhất của project còn người khác, bạn cần cấp quyền admin cho người khác trước.</p>
        <p>Muốn xem hoặc nhận bản sao dữ liệu, hãy gửi email từ địa chỉ bạn dùng với Marko tới <ContactLink />. Marko phản hồi trong vòng 30 ngày.</p>
        <p>Khi tài khoản bị xóa, tên và email của bạn không còn gắn với các comment cũ. Nội dung comment vẫn còn trong project, trừ khi bạn yêu cầu xóa cả nội dung. Nếu người khác đã gõ tên bạn trong comment của họ, chữ đó vẫn còn.</p>
        <p>Bạn có thể tắt email thông báo trong phần cài đặt của từng project, và gỡ quyền của Marko tại trang <TextLink><a href="https://myaccount.google.com/connections">kết nối của tài khoản Google</a></TextLink>.</p>
      </Section>

      <Section title="7. Bảo mật">
        <p>Marko dùng HTTPS, cookie mà mã JavaScript không đọc được và kiểm tra quyền ở mọi yêu cầu. Không hệ thống nào an toàn tuyệt đối, nên đừng upload mật khẩu hay khóa bí mật.</p>
      </Section>

      <Section title="8. Thay đổi">
        <p>Khi chính sách thay đổi, Marko cập nhật trang này và ngày ở đầu trang.</p>
      </Section>
    </LegalPage>
  )
}
