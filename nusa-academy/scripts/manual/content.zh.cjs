// 用户手册（简体中文）。与 content.cjs 的章节和截图一一对应。
// The app itself is in English, so the names in **bold** stay in English: they
// are the labels the reader taps. Keep this file in step with content.cjs.
// B: the academy (brands.cjs).

module.exports = (B) => {
  const SITE = B.site;
  const STAGES = B.stages
    .map((s, i) => `**${s}**（${B.stagesZh[i]}）`)
    .join("、");
  const N = B.stages.length === 5 ? "五" : "四";

  const start = (who, home, shots = ["more"]) => ({
    title: "开始使用",
    shots,
    lead: `${who}在手机或电脑上打开 **${SITE}**，用您的电邮和密码登录。`,
    steps: [
      "忘记密码？在登录页点 **Forgot password?**，然后打开电邮里的链接重设。",
      "把应用装到手机上：在 Chrome 打开菜单（⋮），选 **Install app** 或 **Add to Home screen**。iPhone 请在 Safari 点“分享” → **Add to Home Screen**。",
      `**${home}** 是您的首页。手机底部的导航栏通往主要页面；**More** 打开其余页面。在电脑上，所有页面都列在左边。`,
      "页面顶部：**?** 重播首页的简短导览，**铃铛** 显示您的通知，箭头图标用来登出。",
    ],
    tip: "第一次打开首页时，会有一段简短导览介绍每个部分的用途。随时点 **?** 可以再看一次。",
  });

  const account = (extra = []) => ({
    title: "我的账户",
    shots: ["account"],
    lead: "打开 **More → Account**，管理您的个人资料以及应用联系您的方式。",
    steps: [
      "**Profile**：您的姓名、手机号码和语言。改好后点 **Save profile**。如需更改登录电邮，请联系学院。",
      "**App & phone notifications**：安装应用，并为这部手机开启通知。",
      ...extra,
      "在 **Notifications → Email & WhatsApp choices** 选择哪些消息也通过电邮或 WhatsApp 发送给您。",
    ],
  });

  const bell = {
    title: "通知",
    shots: ["notifications"],
    lead: "学院发给您的所有消息都在铃铛里：预约回复、提醒、教练笔记、新的练习项目、付款和学院公告。",
    steps: [
      "点 **Open** 直接前往消息相关的页面，或点 **Mark read**（标为已读）/ **Remove**（删除）。",
      "**Mark all as read** 会清除铃铛上的红色数字。",
      "**Email & WhatsApp choices**：选择哪些消息也通过电邮或 WhatsApp 发送。",
    ],
  };

  const TICK =
    "勾选 **I have read and agree to the Terms & Conditions**（我已阅读并同意条款与条件）。这一项是必须的。可先点 **Terms & Conditions** 阅读条款，或点 **Download PDF** 保存一份。";
  const LATE =
    "在课程开始前不足 24 小时取消，属于迟取消。单堂课（按堂付费、不是用配套）会收取课程价格的 50%，确认取消前，取消窗口会显示这笔费用。配套课程则改为扣除一个课时。";

  const terms = (who) => ({
    title: "条款与条件",
    shots: ["terms", "account-terms"],
    lead: `学院关于预约课程和购买配套的条款，包括迟取消的收费。${who}每次预约或购买时，都要勾选同意。`,
    steps: [
      `登录后随时可在 **${SITE}/terms** 阅读，或点勾选框旁的 **Terms & Conditions** 链接。`,
      "**Download PDF** 把一份副本存到手机。",
      "**My account → Privacy & consent** 显示您最近同意的版本和日期，并附 **Read** 和 **PDF** 链接。",
      "学院更新条款后，您下次预约或购买时会被要求勾选新版本。已有的课程和配套仍沿用您当时同意的版本。",
    ],
  });

  const VIDEO_APP =
    "如果您的教练使用 CoachNow 或 Skillest 等视频应用，菜单里会有一个以该应用命名的标签（手机上在 **More** 里）。它会在新分页打开教练在该应用的页面，本应用保持打开。如有多位教练，该标签会列出每位教练的链接。";
  const COACH_VIDEO_APP =
    "如果您使用 CoachNow 或 Skillest 等视频应用，菜单里会有通往它的标签（手机上在 **More** 里）。在 **My account → Swing video app** 填入您自己的个人主页链接，您的学员就会有一个通往您页面的标签。";

  const calendar =
    "**Lessons in my calendar**：开启后，您预约的每堂课都会以日历邀请的形式发到电邮，自动出现在 Google 日历（或任何日历）里。改期的课程会跟着移动，取消的课程会消失。如果没收到，请查看垃圾邮件（Spam）文件夹，并把邮件标为“不是垃圾邮件”。";

  // ------------------------------------------------------------------ student
  const student = {
    title: "学员指南",
    intro: `在手机上预约课程、跟进您的 ${B.short} Journey、完成教练布置的练习、购买配套。本指南逐一介绍学员应用的每个页面。`,
    sections: [
      start(
        "您在网站上注册时就会建立账户（也可由学院为您建立）。",
        "My journey",
        ["home", "more"],
      ),
      {
        title: "我的旅程（首页）",
        shots: ["home-full"],
        lead: `首页显示您在 ${B.short} Journey 上的位置，以及接下来的安排。`,
        steps: [
          `${N}个阶段 ${STAGES} 标出您目前所在的阶段。随着球技进步，教练会把您升到下一阶段。`,
          "**Upcoming lessons**（即将上的课）、**Lesson credits left**（剩余课时）和 **Drills to practise**（待练习项目）都是实时统计。",
          "**Upcoming lessons**：“Confirmed” 表示已确认；“Awaiting approval” 表示教练还需要接受这个时间。",
          "**Latest coaching feedback**：教练在上一堂课后写下的反馈和练习重点。**All notes** 打开完整列表。",
        ],
      },
      {
        title: "预约课程",
        shots: ["book", "book-time", "book-confirm"],
        lead: "点底部栏的 **Book**。只需四个简单步骤，页面顶部会一直显示您已选的内容。",
        steps: [
          "**Where?**：选择地点。",
          "**Which lesson?**：选择课程类型，例如 Private Lesson（私人课）。",
          "**Choose a coach**：每位教练都会显示最近的空档。",
          "在一周里选一个空档时间。用箭头查看其他星期。",
          "核对详情，如有需要可给教练留言。页面会显示价格；如果您持有适用于这堂课的配套，则改为扣除一个课时。",
          TICK + "然后点 **Confirm booking**。",
        ],
        tip: "大部分时间会立即确认。有些教练会逐一审批预约：在他们回复之前您会看到 “Awaiting approval”，回复后您会收到通知。页面顶部会说明最多可以提前多久预约。",
      },
      {
        title: "我的预约",
        shots: ["bookings"],
        lead: "您所有的课程：即将上的课在上方，记录在下方。",
        steps: [
          "**Change time** 把课程改到同一位教练的另一个空档。",
          "**Cancel** 需要填写原因。课程开始前 24 小时或更早取消是免费的。",
          LATE + "这笔费用会显示在 **Packages → To pay**。",
          "**Add to my calendar** 把一堂课存到手机日历。",
          "**History** 保留被拒绝、已取消和已上过的课程，并附原因。",
        ],
      },
      {
        title: "练习",
        shots: ["practice"],
        lead: "教练给您布置的练习项目，包括重复次数和完成期限。",
        steps: [
          "打开 **How to do the drill** 查看步骤（如果教练附上了视频，也可以观看）。",
          "每次练习后点 **Log practice** 记录：日期、重复次数、分钟数、成功率和练习情况。教练都看得到。",
          "完成一个练习项目后，勾选 **I’ve finished this drill — send it to my coach for review**，交给教练审核。",
        ],
      },
      {
        title: "进度与视频",
        shots: ["progress"],
        lead: "打开 **More → Progress & videos**，查看您完整的训练记录。",
        steps: [
          `**Journey**：您的 ${B.short} 阶段和里程碑。打勾表示已达成。`,
          "**Lesson notes**：每堂课的目标、教练观察、技术反馈、练习重点和进步情况。",
          "**Assessments**：各项技能评分、强项、需要加强的地方和您的目标。",
          "**Videos**：课堂上拍的挥杆视频，可在手机上观看。",
          VIDEO_APP,
        ],
      },
      {
        title: "配套与付款",
        shots: ["packages", "buy", "buy-terms"],
        lead: "配套以更优惠的价格提供多个课时。每上一堂课扣除一个课时。",
        steps: [
          "点 **Buy a package** 并选择一个配套。页面会显示价格、课时数、有效期和适用的课程。",
          "点 **Buy**，然后" + TICK + "点 **Continue**。",
          "按显示的方式付款（例如银行转账或 DuitNow 到说明中的账户），然后点 **Pay**，填写参考编号并上传收据照片。",
          "学院确认收到款项后，课时就会加入，您也会收到通知。在此之前显示 “Waiting for verification”（等待核实）。",
          "**To pay** 列出仍待付的款项，例如没有用配套预约的课程或迟取消费用。**Payments & receipts** 保存您的收据。",
          "配套下的 **Credit history** 显示每个课时的扣除或增加记录。",
        ],
      },
      {
        title: "高尔夫资料",
        shots: ["profile"],
        lead: "打开 **More → Golf profile**，让教练了解您的球技。",
        steps: [
          "球龄、差点、常去的练习场、高尔夫目标以及您最适合的学习方式。",
          "**Health notes for the coach**：教练为了安全指导您而需要知道的任何健康状况。",
          "保存后会立即更新学院的记录。",
        ],
      },
      terms("您"),
      account([calendar]),
      bell,
    ],
  };

  // ------------------------------------------------------------------ parent
  const parent = {
    title: "家长与监护人指南",
    intro:
      "用一个账户为孩子注册、预约课程、跟进进度和购买配套。孩子不需要自己的登录账户。",
    sections: [
      start(
        "在网站上建立账户：注册时选择 **Parent / Guardian**。",
        "My family",
      ),
      {
        title: "我的家庭（首页）",
        shots: ["home"],
        lead: `每位与您账户关联的孩子都有一张卡片，显示其 ${B.short} 阶段和下一堂课。`,
        steps: [
          "卡片上的 **Progress** 和 **Practice** 打开该孩子的记录。",
          "您只能看到与您账户关联的孩子。",
        ],
      },
      {
        title: "添加孩子",
        shots: ["register"],
        lead: "在首页点 **Add a junior**。",
        steps: [
          "填写孩子的名字和姓氏、出生日期以及您与孩子的关系（性别可不填）。",
          "勾选 **guardian consent**（监护人同意，《2010年个人资料保护法》PDPA 规定必须）。视频同意可选：它允许教练为您的孩子录制挥杆视频，您之后也可以撤回。",
          "点 **Register junior**。孩子会立即出现在您的首页。",
        ],
      },
      {
        title: "预约课程",
        shots: ["book", "book-confirm"],
        lead: "点底部栏的 **Book**。如果有多个孩子，先选择 **这堂课是给谁的**。",
        steps: [
          "**Where?** → **Which lesson?** → **Choose a coach** → 选择一个空档时间。",
          "核对详情。如果孩子持有适用于这堂课的配套，会扣除一个课时。",
          TICK + "您是代表孩子同意。然后点 **Confirm booking**。",
        ],
        tip: "有些教练会逐一审批预约：在他们回复之前您会看到 “Awaiting approval”，回复后您会收到通知。",
      },
      {
        title: "预约记录",
        shots: ["bookings"],
        lead: "家里每个孩子的课程：即将上的课在上方，记录在下方。",
        steps: [
          "课程开始前 24 小时或更早，可免费 **Change time**（改时间）或 **Cancel**（取消）。",
          LATE + "这笔费用会显示在 **Packages → To pay**。",
          "**History** 显示被拒绝、已取消和已上过的课程，并附原因。",
        ],
      },
      {
        title: "进度",
        shots: ["progress"],
        lead: "孩子的训练记录。如有多个孩子，在顶部选择孩子。",
        steps: [
          `**Journey**：孩子的 ${B.short} 阶段和里程碑。`,
          "教练写的 **Lesson notes**（课堂笔记）、**Assessments**（评估）和 **Videos**（视频）。",
          VIDEO_APP,
        ],
      },
      {
        title: "练习",
        shots: ["practice"],
        lead: "打开 **More → Practice**：教练给孩子布置的练习项目。",
        steps: [
          "记录每次练习（日期、重复次数、分钟数、练习情况），让教练看到课与课之间的努力。",
          "勾选练习已完成，交给教练审核。",
        ],
      },
      {
        title: "配套与付款",
        shots: ["packages", "buy", "buy-terms"],
        lead: "打开 **More → Packages**。配套按每个孩子购买。",
        steps: [
          "点 **Buy a package**，先选孩子，再选配套。",
          "点 **Buy**，然后" + TICK + "点 **Continue**。",
          "按说明付款，然后点 **Pay**，填写参考编号并上传收据照片。",
          "在学院确认收到款项之前显示 “Waiting for verification”；确认后课时就会加入，您也会收到通知。",
          "**To pay** 列出仍待付的款项，包括迟取消费用。**Payments & receipts** 保存您的收据。",
        ],
      },
      {
        title: "高尔夫资料",
        shots: ["profile"],
        lead: "打开 **More → Golf profile**，为教练更新每个孩子的资料：球龄、差点、常去的练习场、目标、最适合的学习方式和健康状况。",
        steps: [],
      },
      terms("您（作为家长或监护人）"),
      account([calendar]),
      bell,
    ],
  };

  // ------------------------------------------------------------------ coach
  const coach = {
    title: "教练指南",
    intro:
      "一天的课程、预约和学员训练记录都在这里：接受课程、写课堂笔记、布置练习、记录出勤、查看收入。",
    sections: [
      start("学院会通过电邮邀请您：打开链接并设置密码。", "Today"),
      {
        title: "今天（首页）",
        shots: ["home"],
        lead: "您一天的教学安排。",
        steps: [
          "**Lessons today**（今天的课）、**Next 7 days**（未来 7 天）和 **Assigned students**（分配的学员）都是实时统计。",
          "**Today’s schedule**：每堂课的地点和学员。",
          "**My students**：学院分配给您的学员。",
        ],
      },
      {
        title: "预约",
        shots: ["bookings"],
        lead: "等待您处理的课程申请，以及未来 60 天内已预约的所有课程。",
        steps: [
          "**Requests**：点 **Approve** 确认课程，或点 **Decline** 并填写学员会看到的原因。",
          "**Upcoming lessons**：所有已确认的课程。",
          "**Google Calendar** 连接您的日历（见“我的账户”）。**My availability** 设置您的教学时间。",
        ],
        tip: "您的课程是立即确认还是需要您审批，由学院按教练、地点和课程设定。",
      },
      {
        title: "学员与训练记录",
        shots: ["students", "student", "student-drills"],
        lead: "点 **Students** 并打开一位学员。您在这里记录的一切都会保存到学院的数据库。",
        steps: [
          `**${B.short} stage**：选择阶段后点 **Set**。升级时学员会收到通知。`,
          "**Lesson notes**：课后点 **Write lesson notes**：目标、观察、技术反馈、练习重点和进步情况。可以分享给学员，或先存为草稿。**Coach-only notes**（教练私人笔记）永远不会给学员或家长看到。",
          "**Assessments**：点 **New assessment**，填写各项技能评分、强项、弱项和目标。",
          "**Milestones**：点 **Add a milestone** 并设定目标日期；达成后打勾（学员会收到通知）。",
          "**Drills**：点 **Assign a drill**，从练习库选择项目，填写说明、重复次数和期限。您能看到学员记录的每次练习，并可以审核。",
          "**Videos**：点 **Upload a swing video**（仅限已同意录像的学员）。视频只能在应用内播放。",
          COACH_VIDEO_APP,
        ],
      },
      {
        title: "出勤",
        shots: ["attendance"],
        lead: "每堂课后，为每位学员记录出勤。",
        steps: [
          "**Present**（出席）和 **Late**（迟到）扣除一个配套课时。**No-show**（缺席）只有在学院对缺席收费时才扣除。**Excused**（请假）从不扣除。",
          "如有需要可加备注。在该堂课的教练酬劳获批之前，都可以修改。",
          "过去 7 天内的课程在开始后会出现在这里。",
        ],
      },
      {
        title: "可上课时间",
        shots: ["availability"],
        lead: "打开 **More → Availability**：按地点设置学员每周可以预约您的时间。",
        steps: [
          "勾选您教课的日子并设置时间。点 **+ Add second block** 设置分段时间（例如中间午休）。",
          "点 **Save availability**。学员只能在这些时间、地点营业时间以及学院预约提前期限内预约。",
          "**Time off**：添加休假、比赛或约会。这段时间没有人能预约您。",
        ],
      },
      {
        title: "收入",
        shots: ["earnings"],
        lead: "打开 **More → Earnings**：根据已上的课程和您的酬劳规则计算的收入。",
        steps: [
          "用箭头切换月份。每堂课都会显示酬劳。",
          "**Statements**：学院每月制作并批准结算单，付款后标记为已付。",
          "**My pay rules** 由学院设定。如有疑问请联系学院。",
        ],
      },
      {
        title: "练习库",
        shots: ["drills"],
        lead: "打开 **More → Drill library**：学院的练习项目加上您自己的项目。",
        steps: [
          "按类别筛选（全挥杆、开球、推杆……）。",
          `点 **Add drill** 保存您自己的项目：步骤、难度、重复次数、分钟数、${B.short} 阶段以及可选的视频链接。`,
          "在学员的 **Drills** 标签里布置练习项目。",
        ],
      },
      account([
        "**Google Calendar**：开启后，每堂预约您的课都会以日历邀请发来，自动出现在您的日历里。如果没收到邀请，请查看垃圾邮件文件夹，并标为“不是垃圾邮件”。",
        "**No double booking**：贴上您自己日历的私密地址，您在那个日历上忙碌的时间就不能在应用里被预约。",
        "**Swing video app**：填入您在 CoachNow、Skillest 或类似应用的个人主页链接（完整的 https:// 链接）和应用名称，然后点 **Save link**。您的学员和家长会有一个通往它的菜单标签。留空则使用学院的链接。",
      ]),
    ],
  };

  // ------------------------------------------------------------------ staff (manager and super admin)
  const staffSections = (role) => {
    const admin = role === "admin";
    const list = [
      {
        title: "概览（首页）",
        shots: ["home"],
        lead: "来自学院数据库的实时数据。",
        steps: [
          "学员人数（以及 30 天内的新学员）、在职教练、地点、课程和用户账户。",
          ...(admin
            ? [
                "**Academy setup**：开放预约前需要完成的事项清单。点任何一行即可前往设置。",
              ]
            : [
                "**Your permissions**：Super Admin 允许您做的事。没有权限的页面会被隐藏。",
              ]),
          "**By location**：每个地点的教练、学员和课程。",
        ],
      },
      {
        title: "课程表",
        shots: ["schedule"],
        lead: "按日或按周查看每一堂课。按地点和教练筛选，然后点 **Show**。",
        steps: [
          "**Day** / **Week** 和箭头用来切换日期；**Today** 回到今天。",
          "**Move** 为课程改日期和时间；**Cancel** 需要填写原因。学员会收到通知。",
          "**Requests (n)** 打开等待审批的课程。",
        ],
      },
      {
        title: "预约申请",
        shots: ["requests"],
        lead: "需要审批的教练和课程的预约申请。",
        steps: ["**Approve** 建立课程。**Decline** 需要填写原因，学员会看到。"],
      },
      {
        title: "新增预约（电话或柜台）",
        shots: ["book"],
        lead: "在课程表点 **New booking**，为学员预约。",
        steps: [
          "选择学员、地点、教练和课程，然后选日期和开始时间。**Length** 留空则使用课程的标准时长。",
          "点 **Book lesson**。职员的预约会立即确认，也可以在教练公布的时间以外；但营业时间、休息日、休假、容量和重复预约仍会检查。",
        ],
      },
      {
        title: "学员",
        shots: ["students", "student"],
        lead: "所有学员：成人和青少年，有或没有自己的登录账户。",
        steps: [
          "按姓名或电邮搜索，或按状态、年龄和地点筛选。",
          "点 **Add student** 为临时上门或没有应用账户的学员建档。自行注册的人，以及由家长注册的孩子，会自动出现。",
          "打开学员可查看资料、**Parents & guardians**（家长与监护人）、**Coaches**、同意记录和状态。**Coaching record** 打开其课堂笔记、评估、里程碑、练习和视频。",
          "归档学员会把他从列表中隐藏（记录会保留）。如收到 PDPA 删除资料的要求，先归档，再选择 **Erase data**。",
        ],
      },
      {
        title: "学员的配套与付款",
        shots: ["student-packages"],
        lead: "在学员页面打开 **Packages & payments**。",
        steps: [
          "**Sell a package**：在柜台出售配套。选择配套，如有需要可改价格（附备注），选择立即开始或付款后开始。",
          "**Record a payment**：为配套或按堂付费的课程记录付款（现金、转账……）。",
          "**Adjust credits**（例如 +2 或 −1，需填原因）和 **Extend expiry**（延长有效期）。每次更改都保存在 **Credit history**。",
          "退款和取消的销售也在这里记录。",
          "**Late cancellation fees**：迟取消的单堂课会显示 **Late cancellation fee (50%)**，付款方式与课程相同。只要还没有付过款，**Waive fee**（需填原因）可以免除这笔费用。学员会收到通知。",
        ],
      },
      {
        title: "付款",
        shots: ["payments", "payment"],
        lead: "学员和家长上传的收据在 **To check** 下等待核实。",
        steps: [
          "打开一笔付款，把收据和参考编号与银行记录核对，然后点 **Verify — money received**：课时会加入，付款人会收到收据。或者点 **Not accepted** 并填写原因；付款人会看到，并可以重新提交。",
          "**Checked** 列出已核实或已拒绝的付款。",
        ],
      },
      {
        title: "付款方式",
        shots: ["methods"],
        lead: "在付款页面点 **Payment methods**：付款人付款时看到的内容。",
        steps: [
          "在 **Instructions for payers** 填写银行账户和 DuitNow 资料。",
          "选择是否需要参考编号和上传收据，以及开启或关闭各种付款方式。",
        ],
      },
      {
        title: "出勤",
        shots: ["attendance"],
        lead: "任何日期、任何教练需要记录出勤的课程。",
        steps: [
          "**Present** 和 **Late** 扣除一个课时；**No-show** 只有在学院对缺席收费时才扣除；**Excused** 从不扣除。",
          "在该堂课的教练酬劳获批之前，出勤记录都可以修改。",
        ],
      },
      {
        title: "课程配套",
        shots: ["packages"],
        lead: "学员可以购买的配套。",
        steps: [
          "**Add package**：名称、价格、课时数、有效天数和适用对象。然后选择适用的课程和地点。",
          "价格和课时会复制到每一笔销售里，所以修改配套不会影响已售出的配套。",
          "**Expire due packages** 立即整理所有余额（记录出勤时也会自动执行）。",
        ],
      },
      {
        title: "教练酬劳",
        shots: ["coach-pay"],
        lead: "收入按每堂已出席的课程和酬劳规则计算。",
        steps: [
          "**Pay rules**：按堂、按小时、按百分比、团体课按场次或按人数，可按教练、课程、地点和日期设定。",
          "**Without a pay rule** 统计没有任何规则适用的课程：添加规则后重新计算。",
          "为某位教练和月份点 **Build statement**，核对（有更改后点 **Recalculate**），点 **Approve** 批准，然后点 **Mark paid**。教练会在 Earnings 里看到。",
        ],
      },
      {
        title: "教练",
        shots: ["coaches"],
        lead: "教练资料、每位教练的教学地点以及负责的学员人数。",
        steps: [
          "点 **Invite a coach** 通过电邮邀请教练。打开教练可查看资料、地点、预约是自动确认还是需要审批，以及可上课时间。",
          "**Swing video app**：在教练页面可设置其 CoachNow 或 Skillest 个人主页链接（教练也可以在 My account 自行设置）。其学员会有通往它的标签；没有设置的教练使用 Settings 里学院的链接。",
        ],
      },
      {
        title: "练习库",
        shots: ["drills"],
        lead: "所有教练都可以布置的练习项目。点 **Add drill** 扩充学院的练习库；教练自己的项目列在下方。",
        steps: [],
      },
      {
        title: "报表",
        shots: ["reports"],
        lead: "选择时间段（或 **This month**、**Last month**、**Last 90 days**、**This year**）和地点，然后点 **Show**。",
        steps: [
          "已上的课程、出勤、新学员、收到的款项和售出的配套，附每周图表。",
          `按教练、地点和课程细分，以及按 ${B.short} 阶段统计学员。`,
          "**Export (CSV)** 可用 Excel 或 Google Sheets 打开。",
        ],
      },
      {
        title: "消息",
        shots: ["messages"],
        lead: "发送公告，并查看电邮、WhatsApp 和手机通知的发送情况。",
        steps: [
          "填写标题和内容，选择对象（所有人、学员、家长、教练或职员），也可以选择地点以及链接到应用里的某个页面。",
          "勾选此框，可同时通过电邮、WhatsApp 和手机通知发送给允许接收的人。",
          "**Sent announcements** 和发送列表显示已发出和发送失败的消息。",
        ],
      },
      {
        title: "地点",
        shots: ["locations"],
        lead: "上课的地方。",
        steps: [
          "点 **Add location**，然后设置地址、营业时间、休息日（假期）、设施以及可同时进行的课程数量。",
        ],
      },
    ];
    if (admin) {
      list.push(
        {
          title: "课程与价格",
          shots: ["programmes"],
          lead: "学院教授的课程：课程时长、人数上限和每个地点的价格。",
          steps: ["点 **Add programme**，然后选择开课的地点和价格。"],
        },
        {
          title: "用户与角色",
          shots: ["users"],
          lead: "所有拥有账户的人。角色决定一个人能进入哪个门户和查看哪些资料。",
          steps: [
            "**Invite user** 通过电邮邀请经理、教练或其他职员。",
            "打开某人可授予或移除角色、重发邀请或停用账户。",
            "**Owner**（学院业主）：使用同一个门户，拥有其中所有权限，包括管理经理和权限设置；但 Owner 不能授予或移除 Super Admin 或 Owner 角色，也不能更改 Super Admin 的账户。只有 Super Admin 可以把某人设为 Owner；设为 Owner 之后，任何人（包括 Super Admin）都不能在应用里更改或停用 Owner 的账户。",
          ],
        },
        {
          title: "角色权限",
          shots: ["access"],
          lead: "决定经理（及其他角色）可以做什么。更改立即生效；数据库会在每次请求时执行这些权限。",
          steps: [
            "学员、家长和教练永远只能看到自己的记录。不建议把财务或审计权限给予教练。",
          ],
        },
        {
          title: "设置",
          shots: ["settings"],
          lead: "全学院的规则：学院名称、预约提前期限和最多可提前多久预约、取消和缺席规则、隐私声明版本以及资料清理。每次更改都会记录在审计日志里。",
          steps: [
            "**Swing videos → video app**：要为教练、学员和家长提供通往外部视频应用（例如 CoachNow）的菜单标签，填写应用名称和完整的 https:// 链接，然后点 **Save**。教练自己的个人主页链接（在教练页面）会优先用于其学员。清空链接即可移除标签。在本应用上传的视频不受影响。",
          ],
        },
        {
          title: "条款与条件",
          shots: ["terms"],
          lead: "打开 **More → Terms & Conditions**：学员和家长在预约课程或购买配套时勾选同意的条款。",
          steps: [
            "**Fee and notice**：单堂课的迟取消费用（初始为 50%）、取消和改期需提前的小时数，以及配套课程是否扣除课时。条款会引用这些数字，所以在这里更改会立即反映在条款文字中。点 **Save**。",
            "**Terms text**：编辑条款文字。“## ” 开头为标题，“- ” 开头为项目符号；括号里的字，例如 {late_fee_percent}，会由设置自动填入。",
            "点 **Preview** 以学员看到的样子阅读，然后点 **Publish as version N** 发布。所有人在下次预约或购买时都要勾选新版本；之前的同意记录保留原版本。**Discard changes** 回到已发布的文字。",
            "**Versions**：每个版本由谁、在何时发布，其 PDF，以及有多少人同意。",
          ],
          tip: "初始文字只是范本。在依赖它之前，请先与学院（如有需要，也与律师）核对。",
        },
        {
          title: "审计日志",
          shots: ["audit"],
          lead: "每一次对角色、款项、预约和设置的更改：谁、做了什么、在何时。只能查看，不能修改。可按记录类型筛选。",
          steps: [],
        },
      );
    }
    return list;
  };

  const manager = {
    title: "经理指南",
    intro:
      "日常管理学院：课程表、学员、付款、出勤、配套、教练酬劳、报表和消息。Super Admin 决定您可以打开哪些页面。",
    sections: [
      start("学院会通过电邮邀请您：打开链接并设置密码。", "Overview"),
      ...staffSections("manager"),
      account(),
    ],
  };

  const admin = {
    title: "Super Admin 指南",
    intro:
      "经理能做的一切，加上学院的设置：课程与价格、用户与角色、权限、设置和审计日志。学院业主（Owner）也使用本指南。",
    sections: [
      start("用 Super Admin 账户登录。", "Overview"),
      ...staffSections("admin"),
      account(),
    ],
  };

  return { MANUALS: { student, parent, coach, manager, admin }, SITE };
};
