import { passwordProblem } from '@vietlearning/contracts/api';

const WORDS = `
ban ghe sach but phan bang giay muc thu tem hop tui nap khoa cua rem
ong ba cha me anh chi em chau thay co tro lop truong lang xom
cay la hoa re canh mam non hat qua trai vuon rung nui doi thung
song suoi ho ao bien cat da soi dat boi may mua nang gio suong tuyet
sang trua chieu toi dem trang sao troi dong tay nam bac xuan ha thuong he
cam quyt buoi chanh tao le dao man oi mit xoai dua chuoi nho hong sim
com chao bun mien pho xoi banh keo sua nuoc mut che sup mon nem
ga vit ngong ngan chim ca tom ech nai voi gau tho soc huou
sen cuc mai lan truc tre lieu thong bach tung phuong moc
dan trong ken vui cuoi nghe doc viet ve chay nhay di bo
`.trim().split(/\s+/);

function randomBelow(limit: number): number {
  const sample = new Uint32Array(1);
  // Bỏ phần dư ở cuối miền uint32 để mỗi kết quả có cùng xác suất.
  const cutoff = 2 ** 32 - (2 ** 32 % limit);
  do {
    crypto.getRandomValues(sample);
  } while (sample[0]! >= cutoff);
  return sample[0]! % limit;
}

export function suggestPassword(username: string): string {
  let password: string;
  do {
    const words = Array.from({ length: 3 }, () => WORDS[randomBelow(WORDS.length)]);
    password = [...words, 100 + randomBelow(900)].join('-');
  } while (passwordProblem(password, username) !== null);
  return password;
}
