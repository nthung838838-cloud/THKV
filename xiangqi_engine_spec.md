# Tai lieu Engine Co Tuong

## 1. Muc tieu

Engine la nguon su that duy nhat cho:

- Kiem tra nuoc di hop le
- Tinh trang thai van dau
- Ho tro AI tim nuoc tot nhat
- Dong bo luat giua client, backend va bot

Engine nen la mot module dung chung, khong phu thuoc UI hay networking.

## 2. Ban co

- So cot: 9
- So hang: 10
- Toa do: `a0` den `i9`
- Hai ben: `red` va `black`

Quy uoc:

- `red` di truoc
- Phia `red` xuat phat o day duoi tren man hinh mac dinh
- Song nam giua hang 4 va 5

## 3. Kieu du lieu cot loi

### 3.1 PieceType

- `general`
- `advisor`
- `elephant`
- `horse`
- `chariot`
- `cannon`
- `soldier`

### 3.2 PlayerColor

- `red`
- `black`

### 3.3 Move

```json
{
  "from": "a3",
  "to": "a4"
}
```

### 3.4 BoardState

```json
{
  "turn": "red",
  "pieces": [
    {
      "id": "r_general",
      "type": "general",
      "color": "red",
      "position": "e0",
      "alive": true
    }
  ],
  "moveCount": 0,
  "lastMove": null,
  "status": "playing"
}
```

## 4. Trang thai van dau

`status` co the la:

- `waiting`
- `playing`
- `check`
- `finished`

Thong tin bo sung can track:

- `currentTurn`
- `moveHistory`
- `capturedPieces`
- `repetitionMap`
- `timers`
- `winner`
- `finishReason`

## 5. Thiet lap ban co ban dau

Ban co khoi tao 32 quan:

- Moi ben 1 Tuong
- Moi ben 2 Si
- Moi ben 2 Tuong
- Moi ben 2 Ma
- Moi ben 2 Xe
- Moi ben 2 Phao
- Moi ben 5 Tot

Engine nen co ham khoi tao mac dinh:

`CreateInitialBoardState(): BoardState`

## 6. Luat di chuyen tung quan

### 6.1 General

- Di 1 o theo chieu doc hoac ngang
- Chi duoc nam trong cung 3x3
- Khong duoc de hai tuong doi mat truc tiep tren cung mot cot ma khong co quan chan

Cung:

- `red`: cot d-f, hang 0-2
- `black`: cot d-f, hang 7-9

### 6.2 Advisor

- Di cheo 1 o
- Khong duoc ra khoi cung

### 6.3 Elephant

- Di cheo 2 o
- Khong duoc qua song
- Bi chan neu o trung gian co quan

### 6.4 Horse

- Di hinh chu L
- Bi chan neu o vuong goc ke ben bi chiem

### 6.5 Chariot

- Di bao nhieu o tuy y theo doc hoac ngang
- Khong duoc nhay qua quan khac

### 6.6 Cannon

- Di giong Xe khi khong an quan
- Khi an quan phai co dung 1 quan nam giua diem dau va dich den

### 6.7 Soldier

- Di len 1 o theo huong doi thu
- Sau khi qua song co the di ngang 1 o
- Khong duoc di lui

## 7. Kiem tra nuoc di hop le

Engine can tach ro hai tang:

- `GeneratePseudoLegalMoves`: sinh nuoc di theo co hoc tung quan
- `GenerateLegalMoves`: loc bo cac nuoc khien tuong ben di bi chieu hoac vi pham luat doi mat tuong

Khi validate 1 nuoc di, can kiem tra:

- O bat dau co ton tai quan cua nguoi dang di
- O dich nam trong bien ban co
- Nuoc di dung theo luat tung quan
- Neu o dich co quan cung mau thi khong hop le
- Sau khi ap dung tam, tuong ben di khong bi chieu
- Khong tao trang thai hai tuong doi mat sai luat

Ham de xuat:

`ValidateMove(state, move): ValidationResult`

## 8. Phat hien chieu tuong

Ham can co:

`IsInCheck(state, color): boolean`

Can xem xet cac nguon tan cong:

- Xe
- Phao
- Ma
- Tot
- Tuong doi phuong neu doi mat truc tiep

## 9. Ket thuc van dau

Van dau ket thuc khi:

- `checkmate`: ben dang di bi chieu va khong con nuoc hop le
- `stalemate`: ben dang di khong bi chieu nhung khong con nuoc hop le
- `timeout`: het thoi gian
- `resign`: nguoi choi dau hang
- `draw_repetition`: lap lai trang thai theo luat hoa
- `draw_agreement`: hai ben dong y hoa
- `disconnect_forfeit`: mat ket noi qua thoi gian cho phep

Ham de xuat:

`EvaluateGameStatus(state): GameStatusResult`

## 10. Repetition va lich su

Engine can luu dau vet de phat hien lap:

- Hash trang thai ban co
- Luot di
- So lan lap lai

Neu cung mot trang thai xuat hien 3 lan va dung luot, co the xu ly hoa theo rule `draw_repetition`.

## 11. Quan ly thoi gian

Moi phong can track:

- `redRemainingMs`
- `blackRemainingMs`
- `turnStartedAt`

Engine khong can tu quan ly dong ho he thong, nhung can ho tro ap dung timeout vao game state.

## 12. API ham cot loi de xuat

```ts
type ValidationResult = {
  isValid: boolean;
  code?: string;
  message?: string;
};

type GameStatusResult = {
  status: "playing" | "finished";
  winner?: "red" | "black";
  finishReason?: string;
  inCheck?: boolean;
};

function CreateInitialBoardState(): BoardState;
function ValidateMove(state: BoardState, move: Move): ValidationResult;
function ApplyMove(state: BoardState, move: Move): BoardState;
function GenerateLegalMoves(state: BoardState, color: PlayerColor): Move[];
function IsInCheck(state: BoardState, color: PlayerColor): boolean;
function EvaluateGameStatus(state: BoardState): GameStatusResult;
function ComputeStateHash(state: BoardState): string;
```

## 13. Yeu cau cho backend

- Backend phai goi engine de validate moi nuoc di
- Client khong duoc tu quyet dinh ket qua tran
- Ket qua tra ve cho client chi la ban sao cua game state tren server

## 14. Toi uu can thiet

- Dung mang co dinh hoac array 90 o thay vi object long nhau
- Giu map vi tri cua tung quan de generate nuoc nhanh hon
- Tai su dung buffer cho danh sach nuoc di neu viet AI hien nang cao
- Tach logic hash trang thai de dung chung cho repetition va transposition table
