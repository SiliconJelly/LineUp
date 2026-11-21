import fs from 'node:fs';
const T = `
account User f
account-cancel-outline UserMinus
account-circle UserCircle f
account-circle-outline UserCircle
account-group-outline UsersThree
account-multiple-outline Users
account-multiple-plus UserPlus f
account-plus UserPlus f
account-plus-outline UserPlus
account-remove-outline UserMinus
account-search-outline UserFocus
alert Warning f
alert-circle-outline WarningCircle
alert-octagon-outline WarningOctagon
apps SquaresFour
arrow-bottom-left ArrowDownLeft b
arrow-left ArrowLeft b
arrow-right ArrowRight b
bank Bank f
bank-outline Bank
bank-transfer-in HandDeposit
bluetooth Bluetooth b
bluetooth-connect BluetoothConnected b
bluetooth-off BluetoothSlash b
bottle-soda-outline BeerBottle
calendar-check CalendarCheck f
calendar-check-outline CalendarCheck
calendar-remove-outline CalendarX
calendar-sync-outline CalendarDots
calendar-week-begin CalendarBlank f
calendar-week-begin-outline CalendarBlank
camera Camera f
camera-outline Camera
camera-plus-outline CameraPlus
cancel Prohibit
card-account-details IdentificationCard f
card-account-details-outline IdentificationCard
cards Cards f
cards-outline Cards
cash Money
cash-check HandCoins
cash-clock ClockCountdown
cash-multiple Money
cash-plus HandCoins
cash-refund ArrowUUpLeft b
cellphone DeviceMobile
cellphone-check DeviceMobile
cellphone-off DeviceMobileSlash
cellphone-screenshot DeviceMobileCamera
cellphone-wireless Broadcast
chat Chat f
check Check b
check-bold Check b
check-circle CheckCircle f
check-decagram SealCheck f
chevron-left CaretLeft b
chevron-right CaretRight b
circle Circle f
circle-multiple Coins f
circle-multiple-outline Coins
clipboard-check-outline ClipboardText
clock-alert-outline ClockCountdown
clock-check Clock f
clock-check-outline Clock
clock-outline Clock
close X b
close-circle XCircle f
cog-outline GearSix
cone TrafficCone
credit-card-outline CreditCard
crosshairs Crosshair b
crosshairs-gps GpsFix
desk Desk
dots-horizontal DotsThree b
download DownloadSimple b
draw Signature
eye-outline Eye
file-document FileText f
file-document-outline FileText
file-download-outline FileArrowDown
fire Fire f
flag-checkered FlagCheckered
flag-outline Flag
flask-outline Flask
format-list-bulleted ListBullets b
gesture-tap-button HandTap
hand-back-left-outline HandPalm
hand-back-right-outline HandPalm
home House f
home-outline House
image Image f
image-outline Image
lightning-bolt Lightning f
link Link b
link-variant LinkSimple b
lock-outline Lock
logout SignOut
magnify MagnifyingGlass b
magnify-close MagnifyingGlassMinus b
map-marker-alert-outline MapPinLine
map-marker-check-outline MapPin
map-marker-outline MapPin
map-marker-radius-outline MapPinArea
medal Medal f
message ChatCircle f
message-outline ChatCircle
message-processing-outline ChatCircleDots
message-text-outline ChatCircleText
minus Minus b
office-building-outline BuildingOffice
open-in-app ArrowSquareOut b
pause Pause f
phone Phone f
pin PushPin f
play Play f
plus Plus b
plus-circle PlusCircle f
plus-circle-outline PlusCircle
qrcode QrCode
qrcode-scan Scan b
radiobox-blank Circle b
radiobox-marked RadioButton f
refresh ArrowsClockwise b
rocket Rocket f
rocket-launch-outline RocketLaunch
rotate-3d-variant ThreeD
scoreboard-outline Ranking
send PaperPlaneRight f
send-check PaperPlaneTilt f
send-check-outline PaperPlaneTilt
share-variant ShareNetwork
shield Shield f
shield-account-outline ShieldCheckered
shield-check ShieldCheck f
shield-lock-outline ShieldCheck
shield-outline Shield
shield-star ShieldStar f
shoe-cleat SneakerMove
shopping-outline ShoppingBag
snowflake Snowflake
soccer SoccerBall
soccer-field CourtBasketball
star Star f
star-four-points StarFour f
star-outline Star
store Storefront f
store-off-outline Storefront
store-outline Storefront
storefront-outline Storefront
swap-horizontal ArrowsLeftRight b
ticket-confirmation-outline Ticket
timer-sand Hourglass
tray-arrow-down TrayArrowDown
trending-down TrendDown b
trending-up TrendUp b
trophy Trophy f
trophy-award Medal f
trophy-outline Trophy
tshirt-crew TShirt f
tshirt-crew-outline TShirt
undo-variant ArrowUUpLeft b
wallet Wallet f
wallet-outline Wallet
web Globe
wifi WifiHigh b
`.trim().split('\n').map((l) => l.split(' '));
const comps = [...new Set(T.map((r) => r[1]))].sort();
for (const c of comps) if (!fs.existsSync(`node_modules/phosphor-react-native/src/icons/${c}.tsx`)) throw new Error('missing ' + c);
let out = `// Generated from the table in scripts/gen-icons.mjs. Material icon names the
// app already uses, mapped to Phosphor. "fill" marks solid icons (the active
// tab, a done tick) and "bold" marks plain glyphs like plus and arrows, which
// have nothing to fill; the rest take the theme's weight. Names not listed here
// fall back to Material Community Icons.
import type { Icon as PhosphorIcon } from 'phosphor-react-native';
`;
for (const c of comps) out += `import { ${c}Icon as ${c} } from 'phosphor-react-native/src/icons/${c}';\n`;
out += `\nexport const PHOSPHOR: Record<string, readonly [PhosphorIcon, 'fill' | 'bold' | null]> = {\n`;
for (const [n, c, f] of T) out += `  '${n}': [${c}, ${f === 'f' ? "'fill'" : f === 'b' ? "'bold'" : 'null'}],\n`;
out += `};\n`;
fs.writeFileSync('src/components/phosphor.ts', out);
console.log(comps.length, 'components,', T.length, 'names');
