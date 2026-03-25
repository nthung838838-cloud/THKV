# Tai lieu AI Co Tuong

## 1. Muc tieu

AI duoc dung cho:

- Che do danh voi may
- Bot thay the khi matchmaking that bai
- Ho tro tao trai nghiem nhanh va on dinh tren mobile

Yeu cau:

- Tra loi trong muc thoi gian cho phep
- Su dung chung engine luat voi server
- De nang cap do kho ma khong phai viet lai

## 2. Nguyen tac kien truc

AI nen tach thanh 4 lop:

- `MoveGenerator`: lay nuoc hop le tu engine
- `Search`: minimax va alpha-beta
- `Evaluation`: cham diem trang thai ban co
- `TimeManager`: dam bao khong vuot ngan sach thoi gian

Khong nen de AI tu viet rule rieng, vi de lech voi backend authoritative.

## 3. Thuat toan cot loi

Thuat toan tim kiem chinh:

- `Minimax`
- `Alpha-Beta Pruning`
- `Iterative Deepening`

Ban dau nen uu tien ban on dinh va de debug truoc khi them cac ky thuat nang cao hon.

## 4. Muc do kho

| Do kho | Depth toi da | Gioi han thoi gian |
|---|---:|---:|
| Easy | 2 | 100ms |
| Normal | 4 | 300ms |
| Hard | 5 | 600ms |
| Expert | 6-7 | 1000ms |

Ghi chu:

- Khong nhat thiet khoa chat depth co dinh
- Neu thieu thoi gian, AI dung o depth da hoan thanh gan nhat

## 5. Luong xu ly

1. Lay danh sach nuoc hop le
2. Sap xep nuoc theo move ordering
3. Chay iterative deepening tu depth 1 den depth muc tieu
4. Moi node goi minimax + alpha-beta
5. Khi het thoi gian, tra ve best move cua depth hoan thanh cuoi cung

## 6. Ham danh gia

Tong diem = vat chat + vi tri + co dong + an toan tuong + kha nang tan cong + trang thai chien thuat.

Quy uoc:

- Diem duong co loi cho AI
- Diem am co loi cho doi thu

### 6.1 Gia tri quan co

| Quan | Gia tri goi y |
|---|---:|
| General | 10000 |
| Advisor | 110 |
| Elephant | 110 |
| Horse | 300 |
| Chariot | 600 |
| Cannon | 350 |
| Soldier | 70 |

### 6.2 Dieu chinh theo vi tri

- Ma o trung tam: thuong diem
- Xe/Phao tren cot mo: thuong diem
- Tot da qua song: tang gia tri
- Quan bi kem co dong: tru diem

### 6.3 Mobility

Vi du:

`score += legalMoveCount * 2`

Mobility giup AI tranh the bi.

### 6.4 King safety

- Tuong bi lo cot: tru diem
- Doi thu co Xe/Phao ap sat cung: tru diem manh
- Dang bi chieu: tru diem lon

### 6.5 Tactical bonus

- Chieu tuong doi phuong: cong diem
- An quan gia tri cao bang quan gia tri thap: uu tien
- Tao don de doa kep: cong diem nhe

## 7. Soldier scaling

Tot tang suc manh sau khi qua song:

- Truoc song: 70
- Sau song: 140

Neu Tot da tien sau va co kha nang ep cung, co the tang them diem chien luoc.

## 8. Move ordering

Thu tu uu tien de cat tia tot hon:

1. Nuoc an quan
2. Nuoc chieu
3. Nuoc tao de doa chien thuat
4. Nuoc yên lang

Neu co transposition table, uu tien `best move` da luu truoc.

## 9. Iterative deepening

AI tim kiem tang dan:

- Depth 1
- Depth 2
- Depth 3
- ...

Loi ich:

- Luon co ket qua de tra ve
- Thu duoc best move som hon cho move ordering o depth sau
- Giu thoi gian phan hoi on dinh tren mobile

## 10. Alpha-Beta pruning

Alpha-beta giup cat bo nhanh cac nhanh khong can thiet.

Muon hieu qua, can ket hop:

- Move ordering tot
- Danh gia nhanh
- Cau truc du lieu it cap phat bo nho

## 11. Quiescence search

Khi den gioi han depth, neu vi tri dang qua "dong":

- Co nuoc an quan lon
- Co chieu lien tiep

Thi tiep tuc search ngan cho cac nuoc chien thuat chinh de tranh horizon effect.

Ban dau co the chi ho tro capture quiescence de giam do phuc tap.

## 12. Transposition table

Nen them sau khi ban alpha-beta co ban da on dinh.

Moi entry gom:

- `hash`
- `depth`
- `score`
- `nodeType`
- `bestMove`

Cong dung:

- Giam tinh toan lap lai
- Cai thien move ordering

## 13. Zobrist hashing

Dung de tao hash nhanh cho moi trang thai ban co.

Dung chung cho:

- Transposition table
- Phat hien lap lai trang thai

## 14. Repetition detection

AI phai tranh cac line dan den hoa bat loi khi dang co uu the, tru khi day la lua chon tot nhat.

Can theo doi:

- Hash trang thai
- So lan lap lai
- Ben dang di

## 15. Opening book

La tinh nang tuy chon.

Nen tri hoan den sau khi:

- Engine on dinh
- Evaluation tam du dung
- PvP va bot da chay tot

Neu co dung, chi nen gom mot so khai cuoc pho bien nhu:

- Central Cannon
- Screen Horse Defense

## 16. Endgame optimization

Chua can endgame tablebase o giai doan dau.

Toi uu thuc te hon:

- Giam trong so opening khi it quan
- Tang trong so kha nang ep cung, chieu bi, cat mat
- Nhan dien cac the don gian nhu Xe danh Tuong

## 17. Toi uu hieu nang

- Dung board representation nhe, uu tien array 90 o
- Tranh tao object moi trong moi node
- Tai su dung danh sach nuoc di
- Dat gioi han node neu can
- Tach benchmark cho tung thanh phan: generate move, evaluate, search

## 18. Can bang do kho

Do kho khong chi la depth.

Co the dieu chinh bang:

- Depth toi da
- Time budget
- Ty le chon nuoc kem toi uu o Easy
- Muc noise nho trong evaluation o muc de

Vi du:

- Easy: 10% chon nuoc trong top 3 thay vi nuoc tot nhat
- Normal tro len: uu tien nuoc tot nhat

## 19. API de xuat

```ts
type AiDifficulty = "easy" | "normal" | "hard" | "expert";

type SearchLimits = {
  maxDepth: number;
  maxTimeMs: number;
};

type SearchResult = {
  bestMove: Move | null;
  score: number;
  searchedDepth: number;
  searchedNodes: number;
  completed: boolean;
};

function FindBestMove(
  state: BoardState,
  difficulty: AiDifficulty,
  limits?: SearchLimits
): SearchResult;
```

## 20. Lo trinh trien khai hop ly

Giai doan 1:

- Engine hop le
- Minimax + alpha-beta
- Evaluation vat chat + mobility + king safety co ban

Giai doan 2:

- Iterative deepening
- Move ordering
- Time manager

Giai doan 3:

- Transposition table
- Zobrist hashing
- Quiescence search

Giai doan 4:

- Opening book
- Endgame tuning
- Benchmark va tinh chinh heuristic

## 21. Nguyen tac toi uu he thong

- AI danh voi may trong client chi nen dung cho offline mode
- Bot online nen tinh o server de tranh gian lan
- Neu tai server cao, co the tach AI worker rieng thay vi chay chung process Socket.io
