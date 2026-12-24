import { Link } from "react-router-dom"
import { TextLink } from "@/components/TextLink"
import { ContactLink } from "../components/LegalLinks"
import { LegalPage, Section } from "../components/LegalPage"

export function TermsPage() {
  return (
    <LegalPage title="Điều khoản sử dụng" updated="25/12/2026">
      <p className="mt-6">Khi dùng Marko, bạn đồng ý với các điều khoản dưới đây. Nếu không đồng ý, xin đừng dùng dịch vụ.</p>

      <Section title="1. Dịch vụ">
        <p>Marko giúp các nhóm đọc và góp ý tài liệu Markdown và HTML theo project. Mỗi project do quản trị viên của project đó quản lý thành viên và nội dung.</p>
      </Section>

      <Section title="2. Tài khoản">
        <p>Bạn đăng nhập bằng email hoặc tài khoản Google của chính mình. Bạn chịu trách nhiệm giữ an toàn cho hộp thư và tài khoản Google đó, vì ai vào được chúng đều có thể vào Marko.</p>
      </Section>

      <Section title="3. Nội dung của bạn">
        <p>Bạn giữ quyền với tài liệu và comment của mình. Bạn cho phép Marko lưu, xử lý và hiển thị chúng cho thành viên project, chỉ để cung cấp dịch vụ.</p>
        <p>Bạn cần có quyền upload nội dung mình đưa lên. Quản trị viên project có thể xóa tài liệu, comment và thành viên trong project.</p>
      </Section>

      <Section title="4. Những việc không được làm">
        <ul>
          <li>Upload nội dung trái pháp luật, mã độc hoặc nội dung lừa đảo.</li>
          <li>Xâm phạm bản quyền hay quyền riêng tư của người khác.</li>
          <li>Tìm cách truy cập project mà bạn không được mời, hoặc làm gián đoạn dịch vụ.</li>
          <li>Dùng lời mời để gửi thư rác.</li>
        </ul>
        <p>Marko có thể xóa nội dung hoặc khóa quyền truy cập nếu có vi phạm.</p>
      </Section>

      <Section title="5. Giới hạn trách nhiệm">
        <p>Dịch vụ được cung cấp theo hiện trạng, có thể gián đoạn hoặc có lỗi. Hãy giữ bản gốc của tài liệu quan trọng. Trong phạm vi pháp luật cho phép, Marko không chịu trách nhiệm cho thiệt hại gián tiếp hoặc mất dữ liệu.</p>
      </Section>

      <Section title="6. Ngừng sử dụng và thay đổi">
        <p>Bạn có thể ngừng dùng Marko bất cứ lúc nào và tự xóa tài khoản ở trang Tài khoản trong Marko. Marko có thể thay đổi dịch vụ hoặc các điều khoản này. Bản mới được đăng tại đây kèm ngày cập nhật.</p>
      </Section>

      <Section title="7. Quyền riêng tư và liên hệ">
        <p>Cách Marko xử lý dữ liệu được mô tả trong <TextLink><Link to="/privacy">Chính sách quyền riêng tư</Link></TextLink>. Các điều khoản này theo pháp luật Việt Nam. Liên hệ: <ContactLink />.</p>
      </Section>
    </LegalPage>
  )
}
