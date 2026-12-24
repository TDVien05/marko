import {
  CanvasTexture, DirectionalLight, DoubleSide, Group, HemisphereLight, LatheGeometry, Material, Mesh, MeshStandardMaterial, PCFShadowMap,
  PerspectiveCamera, PlaneGeometry, Scene, ShadowMaterial, SRGBColorSpace, Vector2, Vector3, WebGLRenderer,
} from "three"
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js"

const FONT = '"Be Vietnam Pro"'
const INK = "#1d1b33", GREY = "#5c5a6b", MARKER = "#ffd84d", NAVY = "#231f55"
const matte = (color: string, extra = {}) => new MeshStandardMaterial({ color, roughness: 0.9, ...extra })

/** Vẽ chữ lên canvas trong suốt rồi dán lên một mặt phẳng rộng `w`, cao `h`. */
function print(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas")
  const px = 320
  canvas.width = w * px
  canvas.height = h * px
  const c = canvas.getContext("2d")!
  c.scale(px, px)
  draw(c)
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  map.anisotropy = 8
  const mesh = new Mesh(new PlaneGeometry(w, h), new MeshStandardMaterial({ map, transparent: true, roughness: 1 }))
  mesh.renderOrder = 2
  return mesh
}

function write(c: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, weight = 400, color = INK) {
  c.font = `${weight} ${size}px ${FONT}`
  c.fillStyle = color
  c.fillText(text, x, y)
}

const PAGE = { w: 3.6, h: 4.7 }
// Hai dòng được tô: x, y tính từ góc trên trái trang giấy, khớp với chữ vẽ bên dưới.
const STROKES = [{ x: 0.36, y: 2.4, w: 2.68 }, { x: 0.36, y: 2.68, w: 1.24 }]

function page() {
  const g = new Group()
  g.add(new Mesh(new RoundedBoxGeometry(PAGE.w, PAGE.h, 0.05, 3, 0.02), matte("#f7f5f0")))
  const text = print(PAGE.w, PAGE.h, (c) => {
    write(c, "Kế hoạch ra mắt Lá Xanh 2.0", 0.4, 0.68, 0.2, 600)
    write(c, "Sau ba tháng ra mắt, số đơn lặp lại mỗi tuần", 0.4, 1.08, 0.13, 400, GREY)
    write(c, "tăng 25% so với bản 1.x.", 0.4, 1.34, 0.13, 400, GREY)
    write(c, "Giao hàng theo khung giờ", 0.4, 1.84, 0.16, 600)
    write(c, "Khách chọn một trong ba khung giờ.", 0.4, 2.16, 0.13, 400, GREY)
    write(c, "Mỗi khung nhận tối đa 40 đơn để shipper", 0.4, 2.45, 0.137)
    write(c, "kịp giao đúng hẹn.", 0.4, 2.73, 0.137)
    write(c, "Thanh toán bằng ví điện tử", 0.4, 3.26, 0.16, 600)
    write(c, "Giai đoạn đầu hỗ trợ hai ví phổ biến. Tiền mặt", 0.4, 3.58, 0.13, 400, GREY)
    write(c, "khi nhận hàng vẫn được giữ cho khách cũ.", 0.4, 3.84, 0.13, 400, GREY)
  })
  text.position.z = 0.028
  g.add(text)
  const strokes = STROKES.map((s) => {
    const geo = new PlaneGeometry(s.w, 0.24).translate(s.w / 2, 0, 0)
    const m = new Mesh(geo, matte(MARKER))
    m.position.set(s.x - PAGE.w / 2, PAGE.h / 2 - s.y, 0.0265)
    g.add(m)
    return m
  })
  return { g, strokes }
}

function commentCard() {
  const g = new Group()
  g.add(new Mesh(new RoundedBoxGeometry(2.5, 1.04, 0.06, 4, 0.03), matte("#ffffff")))
  const text = print(2.5, 1.04, (c) => {
    c.fillStyle = NAVY
    c.beginPath()
    c.arc(0.34, 0.34, 0.16, 0, Math.PI * 2)
    c.fill()
    c.textAlign = "center"
    write(c, "TQ", 0.34, 0.385, 0.12, 500, "#ffffff")
    c.textAlign = "left"
    write(c, "Trần Minh Quân", 0.6, 0.385, 0.135, 600)
    write(c, "Con số 40 lấy từ đâu vậy chị?", 0.18, 0.78, 0.14)
  })
  text.position.z = 0.034
  g.add(text)
  return g
}

/** Bút dạ, đầu bút ở gốc toạ độ, thân hướng theo trục y. */
function pen() {
  const g = new Group()
  const part = (points: [number, number][], material: Material) =>
    g.add(new Mesh(new LatheGeometry(points.map(([r, y]) => new Vector2(r, y)), 48), material))
  part([[0, 0], [0.05, 0.02], [0.065, 0.2]], matte("#e8b800"))
  part([[0.065, 0.16], [0.1, 0.18], [0.15, 0.5], [0.15, 0.52]], matte(NAVY, { roughness: 0.55 }))
  part([[0.15, 0.52], [0.19, 0.56], [0.2, 0.7], [0.2, 2.1], [0.19, 2.16]], matte(MARKER, { roughness: 0.5 }))
  part([[0.19, 2.16], [0.17, 2.2], [0.17, 2.36], [0.14, 2.42], [0, 2.42]], matte(NAVY, { roughness: 0.55 }))
  return g
}

const clamp = (v: number) => Math.min(Math.max(v, 0), 1)
const ease = (v: number) => 1 - Math.pow(1 - clamp(v), 3)
const DURATION = 2.9

type Options = { still: boolean; isCancelled: () => boolean; onLost: () => void }

/** Dựng cảnh vào `host`, chạy đúng một lần rồi đứng yên. Ném lỗi nếu máy không có WebGL. Trả về hàm dọn dẹp. */
export async function mountHero(host: HTMLElement, { still, isCancelled, onLost }: Options) {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true })
  const canvas = renderer.domElement
  const scene = new Scene()
  const observer = new ResizeObserver(() => resize())
  const lost = () => { renderer.setAnimationLoop(null); onLost() }
  const dispose = () => {
    renderer.setAnimationLoop(null)
    observer.disconnect()
    canvas.removeEventListener("webglcontextlost", lost)
    scene.traverse((o) => {
      if (o instanceof DirectionalLight) o.shadow.dispose()
      if (!(o instanceof Mesh)) return
      o.geometry.dispose()
      if (o.material instanceof MeshStandardMaterial) o.material.map?.dispose()
      if (o.material instanceof Material) o.material.dispose()
    })
    renderer.dispose()
    renderer.forceContextLoss()
    canvas.remove()
  }

  // Chữ vẽ lên canvas cần font đã tải xong, kể cả bộ ký tự tiếng Việt.
  await Promise.all([400, 500, 600].map((w) => document.fonts.load(`${w} 40px ${FONT}`, "Kế hoạch đơn")))
  if (isCancelled()) return dispose

  canvas.style.cssText = "display:block;width:100%;height:100%"
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap

  scene.add(new HemisphereLight("#ffffff", "#efe9dc", 1.95))
  const sun = new DirectionalLight("#fffaf0", 1.5)
  sun.position.set(-3.5, 5, 7)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.radius = 6
  sun.shadow.normalBias = 0.02
  Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 20 })
  scene.add(sun)

  // Mặt bàn trong suốt chỉ nhận bóng, nên cảnh nằm ngay trên nền giấy của trang web.
  const desk = new Group()
  desk.rotation.set(-0.42, -0.3, 0.1)
  scene.add(desk)
  const surface = new Mesh(new PlaneGeometry(14, 14), new ShadowMaterial({ color: "#3a3220", opacity: 0.26 }))
  surface.position.z = -0.12
  const under = new Mesh(new RoundedBoxGeometry(PAGE.w, PAGE.h, 0.05, 3, 0.02), matte("#e9e3d3"))
  under.position.set(0.12, -0.08, -0.075)
  under.rotation.z = -0.07
  const { g: sheet, strokes } = page()
  const card = commentCard()
  const marker = pen()
  desk.add(surface, under, sheet, card, marker)
  desk.traverse((o) => {
    if (!(o instanceof Mesh) || o === surface) return
    const flat = o.geometry instanceof PlaneGeometry
    o.castShadow = !flat
    o.receiveShadow = true
    if (o.geometry instanceof LatheGeometry) (o.material as Material).side = DoubleSide
  })
  surface.receiveShadow = true

  const camera = new PerspectiveCamera(28, 1, 0.1, 60)
  const tip = (i: number, k: number) => new Vector3(STROKES[i].x - PAGE.w / 2 + STROKES[i].w * k, PAGE.h / 2 - STROKES[i].y - 0.05, 0.05)
  const rest = new Vector3(0.5, -1.85, 0.22)
  const lift = new Vector3(0, 0, 0.35)

  function draw(t: number) {
    // 0.3-1.1s tô dòng một, 1.25-1.75s tô dòng hai, rồi đặt bút xuống và comment hiện ra.
    const a = clamp((t - 0.3) / 0.8), b = clamp((t - 1.25) / 0.5)
    strokes[0].scale.x = Math.max(a, 0.001)
    strokes[1].scale.x = Math.max(b, 0.001)
    const hop = clamp((t - 1.1) / 0.15)
    const down = ease((t - 1.75) / 0.8)
    if (t < 1.1) marker.position.copy(tip(0, a))
    else if (t < 1.25) marker.position.lerpVectors(tip(0, 1), tip(1, 0), hop).addScaledVector(lift, Math.sin(hop * Math.PI) * 0.4)
    else marker.position.copy(tip(1, b))
    marker.position.lerp(rest, down).addScaledVector(lift, Math.sin(down * Math.PI))
    // Khi viết bút dựng nghiêng ra ngoài trang; khi nghỉ thì nằm xuống mặt giấy.
    marker.rotation.set(0.95 * (1 - down), 0, -0.6 - 0.75 * down)
    const show = ease((t - 2.1) / 0.6)
    card.visible = show > 0
    card.position.set(1.9, 0.48 - 0.25 * (1 - show), 0.55)
    card.rotation.set(0.1, 0.14, -0.05)
    card.scale.setScalar(0.92 + 0.08 * show)
    card.traverse((o) => {
      if (o instanceof Mesh) Object.assign(o.material as Material, { transparent: true, opacity: show })
    })
    renderer.render(scene, camera)
  }

  let time = still ? DURATION : 0
  function resize() {
    const { clientWidth: w, clientHeight: h } = host
    if (!w || !h) return
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    // Lùi camera vừa đủ để cả cảnh nằm trọn trong khung, dù khung rộng hay cao.
    camera.position.set(0.5, 0, Math.max(2.62, 2.85 / camera.aspect) / Math.tan((camera.fov * Math.PI) / 360) + 0.6)
    camera.updateProjectionMatrix()
    draw(time)
  }

  host.append(canvas)
  canvas.addEventListener("webglcontextlost", lost)
  resize()
  observer.observe(host)
  if (!still) {
    let start = 0
    renderer.setAnimationLoop((ms) => {
      start ||= ms
      time = Math.min((ms - start) / 1000, DURATION)
      draw(time)
      if (time === DURATION) renderer.setAnimationLoop(null)
    })
  }
  return dispose
}
