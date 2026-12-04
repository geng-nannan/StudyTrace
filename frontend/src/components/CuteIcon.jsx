/* Hallmark · genre: playful · theme: Hum · icon-system: StudyTrace
 * pre-emit critique: P5 H4 E5 S5 R4 V4
 */
import {
  Archive, Atom, BarChart3, Bell, BookOpen, Bot, Brain, Calculator, CalendarDays,
  Camera, Check, CheckCircle2, ClipboardList, Clock, Cloud, CloudUpload, Dna, Download,
  Eye, EyeOff, FileQuestion, FileText, FlaskConical, FolderOpen, Globe, GraduationCap,
  HelpCircle, Image, Keyboard, Languages, Lightbulb, Link2, Lock, Map, MapPin, Monitor,
  Moon, Network, NotebookPen, PackageOpen, PenLine, Plug, Plus, RefreshCw, Scale,
  ScrollText, Search, Settings2, SlidersHorizontal, Sparkles, Sun, Target, Trash2,
  Trophy, Unlock, Upload, WandSparkles, XCircle, Zap, Circle, Compass, Layers, Wrench,
} from 'lucide-react'

const ICONS = {
  analytics: BarChart3, archive: Archive, bell: Bell, book: BookOpen,
  brain: Brain, calendar: CalendarDays, camera: Camera, check: Check,
  checkCircle: CheckCircle2, clipboard: ClipboardList, clock: Clock,
  cloud: Cloud, download: Download, eye: Eye, eyeOff: EyeOff, file: FileText,
  folder: FolderOpen, graduation: GraduationCap, help: HelpCircle, image: Image,
  insight: Lightbulb, keyboard: Keyboard, link: Link2, map: Map, monitor: Monitor,
  moon: Moon, network: Network, note: NotebookPen, package: PackageOpen,
  pen: PenLine, plug: Plug, plus: Plus, refresh: RefreshCw, robot: Bot, search: Search,
  settings: Settings2, sparkle: Sparkles, sun: Sun, target: Target,
  trash: Trash2, trophy: Trophy, upload: Upload, uploadCloud: CloudUpload,
  wand: WandSparkles, warning: XCircle, zap: Zap,
  circle: Circle, compass: Compass, layers: Layers, scale: Scale, wrench: Wrench,
  // —— 学科（2026-12-05 补，用于替换学科 emoji）——
  subjectChinese: BookOpen,      // 语文
  subjectMath: Calculator,       // 数学
  subjectEnglish: Languages,     // 英语
  subjectPhysics: Atom,          // 物理
  subjectChemistry: FlaskConical,// 化学
  subjectBiology: Dna,           // 生物
  subjectHistory: ScrollText,    // 历史
  subjectGeography: Globe,       // 地理
  subjectPolitics: Scale,        // 道法
  subjectOther: MapPin,          // 其他
  // —— 题型 ——
  typeChoice: ClipboardList,     // 选择题
  typeFill: PenLine,             // 填空题
  typeEssay: FileQuestion,       // 解答题
  // —— 工具栏（替换 D3 图谱与演示页的 emoji）——
  sliders: SlidersHorizontal,
  lock: Lock,
  unlock: Unlock,
}

export default function CuteIcon({ name, size = 18, className = '', decorative = true, ...props }) {
  const Icon = ICONS[name] || HelpCircle
  return <Icon aria-hidden={decorative ? true : undefined} focusable="false" size={size} strokeWidth={2.25} className={`cute-icon shrink-0 ${className}`} {...props} />
}
