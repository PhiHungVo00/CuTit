/**
 * Dữ liệu tĩnh chép nguyên văn từ packages/content/src/data/{dialects,honorifics,sentences}.json
 * (vì @vietlearning/content chưa có alias trong tsconfig/rspack của apps/mobile).
 */
import type { TokenTag } from '@vietlearning/contracts/a8';

export type DialectRegion = 'north' | 'central' | 'south';

export interface DialectEntry {
  id: string;
  north: string;
  central: string;
  south: string;
  meaning: string;
  reviewed?: boolean;
}

export interface HonorificPair {
  id: string;
  relation: string;
  category?: string;
  relationName: string;
  relationNameEn?: string;
  speakerAge?: number;
  listenerAge?: number;
  speakerGender?: string;
  listenerGender?: string;
  speaker: string;
  listener: string;
  politeParticle?: string;
  ageRelationText?: string;
  contextLevelText?: string;
  example: string;
  explanation: string;
  explanationEn?: string;
  wisdom?: string;
  wisdomEn?: string;
}

export interface SentenceTokenData {
  text: string;
  tag: TokenTag;
}

export interface SentenceBankItem {
  id: string;
  level: number;
  topic: string;
  tokens: SentenceTokenData[];
  accepted: number[][];
  translation: string;
  reviewed: boolean;
}

export const DIALECT_DICTIONARY: readonly DialectEntry[] = [
  {
    "id": "d1",
    "north": "ngô",
    "central": "bắp",
    "south": "bắp",
    "meaning": "Bắp ngô (Corn)",
    "reviewed": true
  },
  {
    "id": "d2",
    "north": "lạc",
    "central": "đậu phụng",
    "south": "đậu phộng",
    "meaning": "Hạt lạc (Peanut)",
    "reviewed": true
  },
  {
    "id": "d3",
    "north": "dứa",
    "central": "thơm",
    "south": "thơm",
    "meaning": "Quả dứa (Pineapple)",
    "reviewed": true
  },
  {
    "id": "d4",
    "north": "roi",
    "central": "mận",
    "south": "mận",
    "meaning": "Quả roi / quả mận (Wax apple)",
    "reviewed": true
  },
  {
    "id": "d5",
    "north": "thìa",
    "central": "muỗng",
    "south": "muỗng",
    "meaning": "Cái thìa / cái muỗng (Spoon)",
    "reviewed": true
  },
  {
    "id": "d6",
    "north": "chậu",
    "central": "thau",
    "south": "thau",
    "meaning": "Chậu rửa (Basin)",
    "reviewed": true
  },
  {
    "id": "d7",
    "north": "váy",
    "central": "váy",
    "south": "đầm",
    "meaning": "Cái đầm / váy (Dress)",
    "reviewed": true
  },
  {
    "id": "d8",
    "north": "ngã",
    "central": "té",
    "south": "té",
    "meaning": "Bị ngã (Fall down)",
    "reviewed": true
  },
  {
    "id": "d9",
    "north": "vào",
    "central": "vô",
    "south": "vô",
    "meaning": "Đi vào (Enter)",
    "reviewed": true
  },
  {
    "id": "d10",
    "north": "gầy",
    "central": "ốm",
    "south": "ốm",
    "meaning": "Gầy gò (Thin)",
    "reviewed": true
  },
  {
    "id": "d11",
    "north": "bát",
    "central": "chén",
    "south": "chén",
    "meaning": "Cái bát / cái chén (Bowl)",
    "reviewed": true
  },
  {
    "id": "d12",
    "north": "mũ",
    "central": "nón",
    "south": "nón",
    "meaning": "Cái mũ / cái nón (Hat)",
    "reviewed": true
  },
  {
    "id": "d13",
    "north": "lợn",
    "central": "heo",
    "south": "heo",
    "meaning": "Con lợn / con heo (Pig)",
    "reviewed": true
  },
  {
    "id": "d14",
    "north": "vừng",
    "central": "mè",
    "south": "mè",
    "meaning": "Hạt vừng / hạt mè (Sesame)",
    "reviewed": true
  },
  {
    "id": "d15",
    "north": "quả",
    "central": "trái",
    "south": "trái",
    "meaning": "Quả / trái cây (Fruit)",
    "reviewed": true
  },
  {
    "id": "d16",
    "north": "ô",
    "central": "dù",
    "south": "dù",
    "meaning": "Cái ô / cái dù (Umbrella)",
    "reviewed": true
  },
  {
    "id": "d17",
    "north": "mì chính",
    "central": "bột ngọt",
    "south": "bột ngọt",
    "meaning": "Mì chính / bột ngọt (MSG)",
    "reviewed": true
  },
  {
    "id": "d18",
    "north": "hoa",
    "central": "bông",
    "south": "bông",
    "meaning": "Bông hoa (Flower)",
    "reviewed": true
  },
  {
    "id": "d19",
    "north": "vâng",
    "central": "dạ",
    "south": "dạ",
    "meaning": "Vâng / dạ (Yes, lễ phép)",
    "reviewed": true
  },
  {
    "id": "d20",
    "north": "đâu",
    "central": "mô",
    "south": "đâu",
    "meaning": "Ở đâu? (Where)",
    "reviewed": true
  },
  {
    "id": "d21",
    "north": "thế nào",
    "central": "răng",
    "south": "sao",
    "meaning": "Thế nào? / sao? (How, why)",
    "reviewed": true
  },
  {
    "id": "d22",
    "north": "gì",
    "central": "chi",
    "south": "gì",
    "meaning": "Cái gì? (What)",
    "reviewed": true
  },
  {
    "id": "d23",
    "north": "này",
    "central": "ni",
    "south": "này",
    "meaning": "Cái này (This)",
    "reviewed": true
  },
  {
    "id": "d24",
    "north": "kia",
    "central": "tê",
    "south": "kia",
    "meaning": "Cái kia, đằng kia (That, over there)",
    "reviewed": true
  },
  {
    "id": "d25",
    "north": "thế",
    "central": "rứa",
    "south": "vậy",
    "meaning": "Như thế / như vậy (Like that, so)",
    "reviewed": true
  },
  {
    "id": "d26",
    "north": "mẹ",
    "central": "mạ",
    "south": "má",
    "meaning": "Người mẹ (Mother)",
    "reviewed": true
  },
  {
    "id": "d27",
    "north": "bố",
    "central": "ba",
    "south": "ba",
    "meaning": "Người bố / người ba (Father)",
    "reviewed": true
  },
  {
    "id": "d28",
    "north": "cốc",
    "central": "ly",
    "south": "ly",
    "meaning": "Cái cốc / cái ly (Drinking glass)",
    "reviewed": true
  },
  {
    "id": "d29",
    "north": "ốm",
    "central": "đau",
    "south": "bệnh",
    "meaning": "Bị ốm / bị bệnh (Sick)",
    "reviewed": true
  },
  {
    "id": "d30",
    "north": "phanh",
    "central": "thắng",
    "south": "thắng",
    "meaning": "Phanh xe / thắng xe (Brake)",
    "reviewed": true
  }
];

export const HONORIFIC_PAIRS_20: readonly HonorificPair[] = [
  {
    "id": "h1",
    "relation": "kin",
    "category": "traditional",
    "relationName": "Sân đình - Bậc thượng thọ",
    "speakerAge": 20,
    "listenerAge": 80,
    "speaker": "cháu",
    "listener": "cụ",
    "politeParticle": "Dạ thưa... ạ",
    "ageRelationText": "Bề trên (Cao niên >70 tuổi)",
    "contextLevelText": "Trang trọng đình làng",
    "example": "Dạ thưa Cụ, cháu xin phép dâng chén trà sen kính mời Cụ xơi nước ạ!",
    "explanation": "Theo tục trọng lão chốn đình làng Bắc Bộ, với các cụ bô lão từ 70 tuổi trở lên, người trẻ luôn xưng 'cháu' (hoặc 'con') và gọi 'Cụ', mở đầu bằng 'Dạ thưa' và kết thúc bằng 'ạ'.",
    "wisdom": "Kính lão đắc thọ! Chốn đình làng tôn ti trật tự, tiếng chào cung kính trước bậc cao niên thể hiện nếp nhà gia phong.",
    "relationNameEn": "Village communal house – the very old",
    "explanationEn": "By the northern village custom of honouring the elderly, young people address elders aged 70+ as 'Cụ' and call themselves 'cháu' (or 'con'), starting with 'Dạ thưa' and ending with 'ạ'.",
    "wisdomEn": "Respect the old and you will live long! In the village hall, a respectful greeting to the elders shows a well-raised family."
  },
  {
    "id": "h2",
    "relation": "kin",
    "category": "kin",
    "relationName": "Gia tộc - Ông Bà",
    "speakerAge": 15,
    "listenerAge": 68,
    "speaker": "cháu",
    "listener": "ông/bà",
    "politeParticle": "Dạ... ạ",
    "ageRelationText": "Bề trên (Bậc ông bà)",
    "contextLevelText": "Thân mật gia đình",
    "example": "Dạ thưa Ông Bà, cháu mới đi học về, cháu kính chúc Ông Bà dồi dào sức khỏe ạ!",
    "explanation": "Trong gia tộc họ hàng, con cháu xưng 'cháu' gọi 'ông/bà', luôn giữ thái độ cung kính, lễ phép.",
    "wisdom": "Uống nước nhớ nguồn! Lời chào ông bà mỗi sớm mai là nét đẹp hiếu đễ ngàn đời của người Việt.",
    "relationNameEn": "Family – grandparents",
    "explanationEn": "Within the family, grandchildren call themselves 'cháu' and address 'ông/bà' (grandfather/grandmother), always respectfully.",
    "wisdomEn": "When you drink water, remember its source! Greeting your grandparents each morning is a timeless Vietnamese act of filial respect."
  },
  {
    "id": "h3",
    "relation": "kin",
    "category": "kin",
    "relationName": "Họ tộc & Xã hội - Bác",
    "speakerAge": 22,
    "listenerAge": 55,
    "speaker": "cháu",
    "listener": "bác",
    "politeParticle": "Dạ... ạ",
    "ageRelationText": "Bề trên (Lớn hơn cha mẹ)",
    "contextLevelText": "Lịch sự trang trọng",
    "example": "Cháu chào Bác ạ! Bác sang chơi xơi nước với bố cháu nhé ạ!",
    "explanation": "Trong văn hóa Bắc Bộ, anh/chị của cha mẹ (cả nam lẫn nữ) đều gọi là 'Bác'. Ngoài xã hội, người trạc tuổi hoặc lớn hơn bố mẹ mình cũng được tôn xưng là 'Bác'.",
    "wisdom": "Gọi 'Bác' xưng 'Cháu' vừa bày tỏ lòng kính trọng bề trên, vừa tạo sự ấm áp, gần gũi như người một nhà.",
    "relationNameEn": "Family & society – Bác",
    "explanationEn": "In the North, the older siblings of your parents (male or female) are 'Bác'. In society, anyone around or above your parents' age is also respectfully called 'Bác'.",
    "wisdomEn": "Calling someone 'Bác' and yourself 'cháu' shows respect while feeling warm and familial."
  },
  {
    "id": "h4",
    "relation": "kin",
    "category": "kin",
    "relationName": "Họ tộc - Chú",
    "speakerAge": 20,
    "listenerAge": 45,
    "listenerGender": "male",
    "speaker": "cháu",
    "listener": "chú",
    "politeParticle": "Dạ... ạ",
    "ageRelationText": "Bề trên (Em trai của cha)",
    "contextLevelText": "Thân mật ngõ xóm",
    "example": "Cháu chào Chú ạ, hôm nay Chú ra đình làng xem hội rước kiệu có vui không ạ?",
    "explanation": "Em trai của cha gọi là 'Chú'. Ngoài xã hội, nam giới trung niên nhỏ hơn cha mình cũng được gọi thân mật là 'Chú'.",
    "wisdom": "Sẩy cha còn chú! Chú bác trong họ luôn là điểm tựa chỉ bảo đường ăn nết ở cho con cháu.",
    "relationNameEn": "Family – Chú",
    "explanationEn": "Your father's younger brother is 'Chú'. In society, middle-aged men younger than your father are also called 'Chú' in a friendly way.",
    "wisdomEn": "Lose your father and you still have your uncle! Uncles are the family's guides on how to live and behave."
  },
  {
    "id": "h5",
    "relation": "kin",
    "category": "kin",
    "relationName": "Họ tộc - Cô / Dì",
    "speakerAge": 20,
    "listenerAge": 43,
    "listenerGender": "female",
    "speaker": "cháu",
    "listener": "cô/dì",
    "politeParticle": "Dạ... ạ",
    "ageRelationText": "Bề trên (Em gái của cha/mẹ)",
    "contextLevelText": "Thân mật gia đình",
    "example": "Dạ cháu chào Cô ạ, Cô mới đi chợ làng về có mua bánh đúc lạc không Cô?",
    "explanation": "'Cô' là em gái của cha, 'Dì' là em gái của mẹ. Khi xưng hô xưng 'cháu', gọi 'cô' hoặc 'dì' đi kèm ngữ điệu ngọt ngào, hiền hậu.",
    "wisdom": "Máu chảy ruột mềm! Xưng hô ngọt ngào với cô dì làm thắm đượm tình thân gia quyến.",
    "relationNameEn": "Family – Cô / Dì",
    "explanationEn": "'Cô' is your father's younger sister, 'Dì' your mother's younger sister. Call yourself 'cháu' and address them as 'cô' or 'dì' in a gentle, warm tone.",
    "wisdomEn": "Blood is thicker than water! Sweet words to your aunts deepen family bonds."
  },
  {
    "id": "h6",
    "relation": "kin",
    "category": "kin",
    "relationName": "Gia đình - Cha Mẹ",
    "speakerAge": 18,
    "listenerAge": 48,
    "speaker": "con",
    "listener": "bố/mẹ",
    "politeParticle": "Dạ thưa... ạ",
    "ageRelationText": "Bề trên sinh thành",
    "contextLevelText": "Ruột thịt gia đình",
    "example": "Con thưa Bố Mẹ, con xin phép được chuẩn bị mâm cơm chiều gia đình ạ!",
    "explanation": "Con cái đối với cha mẹ xưng 'con', gọi 'bố/mẹ' (hoặc 'ba/má' ở miền Nam, 'thầy/u' ở đồng bằng Bắc Bộ xưa).",
    "wisdom": "Công cha như núi Thái Sơn, nghĩa mẹ như nước trong nguồn chảy ra. Luôn thưa gửi khi đi đến nơi về đến chốn.",
    "relationNameEn": "Family – parents",
    "explanationEn": "Children call themselves 'con' and address their parents as 'bố/mẹ' (or 'ba/má' in the South, 'thầy/u' in the old northern countryside).",
    "wisdomEn": "A father's merit is like Mount Thái Sơn, a mother's love like water from the source. Always tell them when you leave and when you come home."
  },
  {
    "id": "h7",
    "relation": "kin",
    "category": "kin",
    "relationName": "Bề trên với Hậu bối",
    "speakerAge": 60,
    "listenerAge": 12,
    "speaker": "bác",
    "listener": "cháu",
    "politeParticle": "nhé / nha cháu",
    "ageRelationText": "Nhỏ hơn nhiều tuổi",
    "contextLevelText": "Thân mật ngõ xóm",
    "example": "Bác chào cháu nhé, cháu ngoan lắm, lại đây bác cho quả thị thơm của vườn đình!",
    "explanation": "Người lớn tuổi khi trò chuyện với trẻ nhỏ xưng danh xưng thế hệ của mình ('bác', 'ông', 'chú') và gọi 'cháu' ân cần.",
    "wisdom": "Yêu trẻ, trẻ đến nhà! Lời xưng hô hiền hậu của bậc cao niên gieo mầm lễ giáo cho con trẻ.",
    "relationNameEn": "Elders to the young",
    "explanationEn": "When older people talk to children, they use their generational title ('bác', 'ông', 'chú') for themselves and call the child 'cháu' kindly.",
    "wisdomEn": "Love children and they will come to you! An elder's kind words plant good manners in the young."
  },
  {
    "id": "h8",
    "relation": "teacher_student",
    "category": "teacher_student",
    "relationName": "Đạo nghĩa - Học trò kính Thầy",
    "speakerAge": 16,
    "listenerAge": 40,
    "speaker": "em",
    "listener": "thầy/cô",
    "politeParticle": "Thưa Thầy/Cô... ạ",
    "ageRelationText": "Bề trên tri thức",
    "contextLevelText": "Trang trọng giảng đường",
    "example": "Em kính chào Thầy ạ, thưa Thầy bài giảng về phong tục làng xã hôm nay rất sâu sắc ạ!",
    "explanation": "Trong quan hệ sư đồ, người học xưng 'em' (hoặc 'con'), gọi 'thầy/cô' kèm từ 'kính thưa' và kết thúc bằng 'ạ'.",
    "wisdom": "Tôn sư trọng đạo! Một chữ là thầy, nửa chữ cũng là thầy; cách xưng hô đo lường cái tâm của người học trò.",
    "relationNameEn": "Students honouring teachers",
    "explanationEn": "Students call themselves 'em' (or 'con') and address teachers as 'thầy' (male) or 'cô' (female), often with 'kính thưa' and ending with 'ạ'.",
    "wisdomEn": "Honour your teacher! Even someone who taught you half a letter is your teacher; how you address them shows your heart."
  },
  {
    "id": "h9",
    "relation": "teacher_student",
    "category": "teacher_student",
    "relationName": "Đạo nghĩa - Thầy bảo ban Trò",
    "speakerAge": 40,
    "listenerAge": 16,
    "speaker": "thầy/cô",
    "listener": "em",
    "politeParticle": "nhé / các em nhé",
    "ageRelationText": "Nhỏ tuổi hơn (Học sinh)",
    "contextLevelText": "Sư phạm mực thước",
    "example": "Thầy khen em hôm nay đã có tinh thần tìm hiểu sâu về di sản văn hóa dân tộc nhé!",
    "explanation": "Thầy cô giáo xưng 'thầy/cô' và gọi 'em' hoặc 'các em', giọng điệu vừa chuẩn mực vừa bao dung, khích lệ.",
    "wisdom": "Lời thầy như gió mùa xuân, nhẹ nhàng mà thấm sâu vào từng nét nhân cách người học.",
    "relationNameEn": "Teachers to students",
    "explanationEn": "Teachers call themselves 'thầy/cô' and address students as 'em' or 'các em', in a tone that is proper yet kind and encouraging.",
    "wisdomEn": "A teacher's words are like a spring breeze: gentle, yet they shape a student's character deeply."
  },
  {
    "id": "h10",
    "relation": "social",
    "category": "social",
    "relationName": "Xã hội - Em kính Anh",
    "speakerAge": 20,
    "listenerAge": 26,
    "listenerGender": "male",
    "speaker": "em",
    "listener": "anh",
    "politeParticle": "ạ / nhé anh",
    "ageRelationText": "Lớn hơn (3 - 8 tuổi)",
    "contextLevelText": "Lịch sự xã giao",
    "example": "Em chào anh, anh cho em hỏi thăm đường vào sân đình làng mình với ạ!",
    "explanation": "Giao tiếp với nam giới lớn hơn từ 3-8 tuổi, người nói xưng 'em' và gọi 'anh' để thể hiện sự lễ độ, khiêm nhường.",
    "wisdom": "Lời nói chẳng mất tiền mua, lựa lời mà nói cho vừa lòng nhau. Xưng 'em' gọi 'anh' luôn mở ra thiện cảm.",
    "relationNameEn": "Society – to an older man",
    "explanationEn": "With a man 3–8 years older, call yourself 'em' and address him as 'anh' to show politeness and modesty.",
    "wisdomEn": "Kind words cost nothing, so choose words that please. Saying 'em' and 'anh' always builds goodwill."
  },
  {
    "id": "h11",
    "relation": "social",
    "category": "social",
    "relationName": "Xã hội - Em kính Chị",
    "speakerAge": 20,
    "listenerAge": 25,
    "listenerGender": "female",
    "speaker": "em",
    "listener": "chị",
    "politeParticle": "ạ / nhé chị",
    "ageRelationText": "Lớn hơn (3 - 8 tuổi)",
    "contextLevelText": "Lịch sự thân thiện",
    "example": "Chị ơi, em chào chị! Chị cho em gửi lời hỏi thăm sức khỏe gia đình mình nhé ạ!",
    "explanation": "Với nữ giới lớn tuổi hơn mình trong phạm vi thế hệ anh chị em, người Việt xưng 'em' gọi 'chị'.",
    "wisdom": "Kính trên nhường dưới, xưng 'chị' ngọt ngào giúp xua tan mọi khoảng cách xa lạ ban đầu.",
    "relationNameEn": "Society – to an older woman",
    "explanationEn": "With a woman older than you but of your generation, Vietnamese say 'em' for themselves and 'chị' for her.",
    "wisdomEn": "Respect those above and yield to those below; a warm 'chị' melts the distance of a first meeting."
  },
  {
    "id": "h12",
    "relation": "social",
    "category": "social",
    "relationName": "Xã hội - Anh nói với Em",
    "speakerAge": 28,
    "listenerAge": 21,
    "speakerGender": "male",
    "speaker": "anh",
    "listener": "em",
    "politeParticle": "nhé / nha em",
    "ageRelationText": "Nhỏ hơn (3 - 8 tuổi)",
    "contextLevelText": "Lịch sự thân thiện",
    "example": "Anh chào em, em cứ ngồi nghỉ chân uống bát nước chè xanh rồi ta cùng làm việc nhé!",
    "explanation": "Người nam lớn tuổi hơn xưng 'anh', gọi 'em', thể hiện phong thái đĩnh đạc, chở che và tôn trọng đối phương.",
    "wisdom": "Làm anh khó đấy, phải đâu chuyện đùa. Lời ăn tiếng nói của người anh cần đĩnh đạc và chân tình.",
    "relationNameEn": "Society – older man to younger",
    "explanationEn": "An older man calls himself 'anh' and the younger person 'em', showing a composed, protective and respectful manner.",
    "wisdomEn": "Being the older brother is no joke: his words should be steady and sincere."
  },
  {
    "id": "h13",
    "relation": "social",
    "category": "social",
    "relationName": "Xã hội - Chị nói với Em",
    "speakerAge": 27,
    "listenerAge": 20,
    "speakerGender": "female",
    "speaker": "chị",
    "listener": "em",
    "politeParticle": "nhé / nha em",
    "ageRelationText": "Nhỏ hơn (3 - 8 tuổi)",
    "contextLevelText": "Ấm áp thân tình",
    "example": "Chị chào em nhé! Chiều nay chị em mình cùng ra đình làng xem múa lân nghen!",
    "explanation": "Người nữ lớn tuổi hơn xưng 'chị', gọi 'em', mang lại cảm giác thân thiện, sẻ chia như chị em một nhà.",
    "wisdom": "Chị ngã em nâng! Lời nhắn nhủ nhẹ nhàng của người chị luôn tạo niềm tin cậy ấm áp.",
    "relationNameEn": "Society – older woman to younger",
    "explanationEn": "An older woman calls herself 'chị' and the younger person 'em', which feels friendly, like sisters in one family.",
    "wisdomEn": "When the older sister falls, the younger one helps her up! An older sister's gentle words build warm trust."
  },
  {
    "id": "h14",
    "relation": "social",
    "category": "social",
    "relationName": "Đồng niên - Bạn bè Lịch sự",
    "speakerAge": 22,
    "listenerAge": 22,
    "speaker": "mình",
    "listener": "bạn",
    "politeParticle": "nhé / nha bạn",
    "ageRelationText": "Ngang hàng (Đồng lứa)",
    "contextLevelText": "Lịch sự xã giao",
    "example": "Chào bạn, mình rất vui được làm quen với bạn tại ngày hội làng hôm nay nhé!",
    "explanation": "Cặp xưng hô 'mình - bạn' là chuẩn mực trung tính, lịch sự khi hai người trạc tuổi nhau mới gặp lần đầu.",
    "wisdom": "Tứ hải giai huynh đệ! Xưng 'mình - bạn' thanh lịch, giữ đúng mực thước văn minh hiện đại.",
    "relationNameEn": "Peers – polite",
    "explanationEn": "'Mình – bạn' is the neutral, polite pair when two people of similar age meet for the first time.",
    "wisdomEn": "All within the four seas are siblings! 'Mình – bạn' is courteous and modern."
  },
  {
    "id": "h15",
    "relation": "social",
    "category": "social",
    "relationName": "Bạn bè - Tri kỷ Ngõ xóm",
    "speakerAge": 20,
    "listenerAge": 20,
    "speaker": "tớ",
    "listener": "cậu",
    "politeParticle": "nhé / nhé cậu / nha",
    "ageRelationText": "Ngang hàng thân thiết",
    "contextLevelText": "Thân mật ngõ xóm",
    "example": "Cậu ơi, chiều mát ra sân đình đá bóng và thả diều với tớ không nào?",
    "explanation": "'Tớ - cậu' là cặp đại từ đặc trưng của bạn bè đồng trang lứa thân thiết ở miền Bắc, mang âm hưởng hồn nhiên tuổi học trò.",
    "wisdom": "Bạn bè chí cốt cùng làng cùng xóm, gọi 'tớ - cậu' vừa vô tư vừa gắn bó keo sơn.",
    "relationNameEn": "Close friends",
    "explanationEn": "'Tớ – cậu' is typical among close friends of the same age in the North, with a carefree school-days feel.",
    "wisdomEn": "Old friends from the same village say 'tớ – cậu': relaxed, yet inseparable."
  },
  {
    "id": "h16",
    "relation": "work",
    "category": "civic",
    "relationName": "Công sở - Nhã nhặn Chuẩn mực",
    "speakerAge": 30,
    "listenerAge": 45,
    "speaker": "tôi",
    "listener": "anh/chị/bác",
    "politeParticle": "ạ / xin phép... ạ",
    "ageRelationText": "Lớn hơn hoặc ngang hàng",
    "contextLevelText": "Lịch sự công sở",
    "example": "Tôi xin phép được gửi biên bản họp đình làng đến anh để anh rà soát giúp ạ.",
    "explanation": "Trong môi trường công việc hoặc hành chính, xưng 'tôi' kết hợp gọi đối phương là 'anh/chị/bác' tạo phong thái chuyên nghiệp, giữ khoảng cách tôn trọng.",
    "wisdom": "Việc công minh bạch, xưng hô rõ ràng. 'Tôi' tự chủ mà vẫn cung kính đối phương.",
    "relationNameEn": "Workplace – courteous",
    "explanationEn": "At work or in offices, use 'tôi' for yourself and 'anh/chị/bác' for the other person: professional, with respectful distance.",
    "wisdomEn": "Clear work, clear address: 'tôi' is self-assured yet still respectful to the other person."
  },
  {
    "id": "h17",
    "relation": "civic",
    "category": "traditional",
    "relationName": "Đình làng - Diễn văn Cộng đồng",
    "speakerAge": 35,
    "listenerAge": 50,
    "speaker": "tôi",
    "listener": "quý vị / các cụ",
    "politeParticle": "Kính thưa... ạ",
    "ageRelationText": "Nhiều độ tuổi",
    "contextLevelText": "Trang trọng đình làng",
    "example": "Kính thưa quý vị quan viên hai họ và bà con chòm xóm, tôi xin phép được khai mạc hội làng!",
    "explanation": "Khi phát biểu trước đình làng hoặc cộng đồng, người nói xưng 'tôi' và kính gọi 'quý vị', 'các cụ bô lão', 'bà con chòm xóm'.",
    "wisdom": "Lời nói chốn ba quân, câu chào nơi sân đình! Nghi thức phát biểu cần đĩnh đạc, trang nghiêm và tề chỉnh.",
    "relationNameEn": "Village hall – public speech",
    "explanationEn": "When speaking before the village or a community, the speaker uses 'tôi' and respectfully addresses 'quý vị', 'các cụ bô lão' (the elders) and 'bà con chòm xóm' (neighbours).",
    "wisdomEn": "Speaking before the community calls for a composed, dignified and proper manner."
  },
  {
    "id": "h18",
    "relation": "traditional",
    "category": "traditional",
    "relationName": "Thiền môn - Kính bái Sư phụ",
    "speakerAge": 25,
    "listenerAge": 60,
    "speaker": "con",
    "listener": "thầy / sư thầy",
    "politeParticle": "A di đà Phật / Bạch Thầy",
    "ageRelationText": "Bậc xuất gia tôn quý",
    "contextLevelText": "Trang nghiêm cổ tự",
    "example": "A di đà Phật, bạch Thầy cho con xin phép được cúng dường hoa quả thanh tịnh lên Tam Bảo ạ!",
    "explanation": "Chốn cửa Phật hoặc tín ngưỡng dân gian, phật tử xưng 'con', kính gọi quý thầy là 'Thầy' hoặc 'Sư thầy' cùng câu niệm Phật.",
    "wisdom": "Tâm tĩnh thì trí sáng. Đến chốn tôn nghiêm, từng lời thưa gửi phải khiêm cung lắng đọng tâm từ.",
    "relationNameEn": "Pagoda – honouring a monk",
    "explanationEn": "At a pagoda or place of worship, Buddhists call themselves 'con' and address monks as 'Thầy' or 'Sư thầy', often with a Buddhist salutation.",
    "wisdomEn": "A calm mind brings clear wisdom. In a sacred place, every word should be humble and serene."
  },
  {
    "id": "h19",
    "relation": "kin",
    "category": "kin",
    "relationName": "Họ tộc - Thím / Mợ",
    "speakerAge": 21,
    "listenerAge": 42,
    "listenerGender": "female",
    "speaker": "cháu",
    "listener": "thím/mợ",
    "politeParticle": "Dạ... ạ",
    "ageRelationText": "Bề trên (Vợ của chú/cậu)",
    "contextLevelText": "Thân mật họ hàng",
    "example": "Dạ cháu chào Thím ạ, Thím đã chuẩn bị nếp hương gói bánh chưng ăn Tết chưa ạ?",
    "explanation": "'Thím' là vợ của chú (em trai bố); 'Mợ' là vợ của cậu (em trai mẹ). Con cháu luôn xưng 'cháu' lễ độ.",
    "wisdom": "Dâu là con, rể là khách. Tôn kính người dâu người thím là giữ trọn nền nếp gia môn sum vầy.",
    "relationNameEn": "Family – Thím / Mợ",
    "explanationEn": "'Thím' is the wife of your father's younger brother; 'Mợ' is the wife of your mother's younger brother. Always call yourself 'cháu' politely.",
    "wisdomEn": "Respecting the women who married into the family keeps the household united."
  },
  {
    "id": "h20",
    "relation": "civic",
    "category": "civic",
    "relationName": "Đoàn thể - Ban Trị sự Làng",
    "speakerAge": 32,
    "listenerAge": 38,
    "speaker": "tôi",
    "listener": "đồng chí",
    "politeParticle": "thưa / báo cáo",
    "ageRelationText": "Đồng sự tổ chức",
    "contextLevelText": "Trang trọng đoàn thể",
    "example": "Báo cáo đồng chí, công tác tu bổ vì kèo mái đình và sân gạch cổ đã hoàn tất chu đáo.",
    "explanation": "Trong công tác đoàn thể, hội đồng làng xã hoặc các tổ chức chính quy, danh xưng 'đồng chí' mang tính bình đẳng và tinh thần trách nhiệm chung.",
    "wisdom": "Chung một ngọn cờ, đồng lòng góp sức vì lợi ích chung của quê hương bản quán.",
    "relationNameEn": "Organisations – village committee",
    "explanationEn": "In organisations, village councils or formal bodies, 'đồng chí' (comrade) expresses equality and shared responsibility.",
    "wisdomEn": "Under one banner, everyone works together for the good of their homeland."
  }
];

export const SENTENCE_BANK: readonly SentenceBankItem[] = [
  {
    "id": "s1",
    "level": 1,
    "topic": "Ăn uống",
    "tokens": [
      {
        "text": "Tôi",
        "tag": "S"
      },
      {
        "text": "ăn",
        "tag": "V"
      },
      {
        "text": "phở",
        "tag": "O"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2
      ]
    ],
    "translation": "I eat phở.",
    "reviewed": true
  },
  {
    "id": "s2",
    "level": 1,
    "topic": "Học tập",
    "tokens": [
      {
        "text": "Chị ấy",
        "tag": "S"
      },
      {
        "text": "đang",
        "tag": "AUX"
      },
      {
        "text": "học",
        "tag": "V"
      },
      {
        "text": "tiếng Việt",
        "tag": "O"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3
      ]
    ],
    "translation": "She is studying Vietnamese.",
    "reviewed": true
  },
  {
    "id": "s3",
    "level": 1,
    "topic": "Thời tiết",
    "tokens": [
      {
        "text": "Hôm nay",
        "tag": "TIME"
      },
      {
        "text": "trời",
        "tag": "S"
      },
      {
        "text": "rất",
        "tag": "ADV"
      },
      {
        "text": "đẹp",
        "tag": "ADJ"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3
      ],
      [
        1,
        0,
        2,
        3
      ]
    ],
    "translation": "The weather is very nice today.",
    "reviewed": true
  },
  {
    "id": "s4",
    "level": 1,
    "topic": "Gia đình",
    "tokens": [
      {
        "text": "Mẹ tôi",
        "tag": "S"
      },
      {
        "text": "nấu",
        "tag": "V"
      },
      {
        "text": "cơm",
        "tag": "O"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2
      ]
    ],
    "translation": "My mother cooks rice.",
    "reviewed": true
  },
  {
    "id": "s5",
    "level": 1,
    "topic": "Chào hỏi",
    "tokens": [
      {
        "text": "Anh",
        "tag": "S"
      },
      {
        "text": "có",
        "tag": "V"
      },
      {
        "text": "khỏe",
        "tag": "ADJ"
      },
      {
        "text": "không",
        "tag": "Q"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3
      ]
    ],
    "translation": "Are you well?",
    "reviewed": true
  },
  {
    "id": "s6",
    "level": 1,
    "topic": "Ăn uống",
    "tokens": [
      {
        "text": "Em",
        "tag": "S"
      },
      {
        "text": "chưa",
        "tag": "NEG"
      },
      {
        "text": "ăn sáng",
        "tag": "V"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2
      ]
    ],
    "translation": "I haven't had breakfast yet.",
    "reviewed": true
  },
  {
    "id": "s7",
    "level": 1,
    "topic": "Ăn uống",
    "tokens": [
      {
        "text": "Tôi",
        "tag": "S"
      },
      {
        "text": "không",
        "tag": "NEG"
      },
      {
        "text": "uống",
        "tag": "V"
      },
      {
        "text": "cà phê",
        "tag": "O"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3
      ]
    ],
    "translation": "I don't drink coffee.",
    "reviewed": true
  },
  {
    "id": "s8",
    "level": 1,
    "topic": "Du lịch",
    "tokens": [
      {
        "text": "Chúng tôi",
        "tag": "S"
      },
      {
        "text": "sẽ",
        "tag": "AUX"
      },
      {
        "text": "đi",
        "tag": "V"
      },
      {
        "text": "Đà Nẵng",
        "tag": "PLACE"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3
      ]
    ],
    "translation": "We will go to Da Nang.",
    "reviewed": true
  },
  {
    "id": "s9",
    "level": 1,
    "topic": "Chào hỏi",
    "tokens": [
      {
        "text": "Bạn",
        "tag": "S"
      },
      {
        "text": "tên",
        "tag": "N"
      },
      {
        "text": "là",
        "tag": "V"
      },
      {
        "text": "gì",
        "tag": "QW"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3
      ]
    ],
    "translation": "What is your name?",
    "reviewed": true
  },
  {
    "id": "s10",
    "level": 1,
    "topic": "Chào hỏi",
    "tokens": [
      {
        "text": "Tôi",
        "tag": "S"
      },
      {
        "text": "là",
        "tag": "V"
      },
      {
        "text": "sinh viên",
        "tag": "O"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2
      ]
    ],
    "translation": "I am a student.",
    "reviewed": true
  },
  {
    "id": "s11",
    "level": 1,
    "topic": "Gia đình",
    "tokens": [
      {
        "text": "Tôi",
        "tag": "S"
      },
      {
        "text": "có",
        "tag": "V"
      },
      {
        "text": "hai",
        "tag": "NUM"
      },
      {
        "text": "con",
        "tag": "CLF"
      },
      {
        "text": "mèo",
        "tag": "N"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3,
        4
      ]
    ],
    "translation": "I have two cats.",
    "reviewed": true
  },
  {
    "id": "s12",
    "level": 1,
    "topic": "Học tập",
    "tokens": [
      {
        "text": "Quyển",
        "tag": "CLF"
      },
      {
        "text": "sách",
        "tag": "N"
      },
      {
        "text": "này",
        "tag": "DEM"
      },
      {
        "text": "rất",
        "tag": "ADV"
      },
      {
        "text": "hay",
        "tag": "ADJ"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3,
        4
      ]
    ],
    "translation": "This book is very interesting.",
    "reviewed": true
  },
  {
    "id": "s13",
    "level": 1,
    "topic": "Mua sắm",
    "tokens": [
      {
        "text": "Cô ấy",
        "tag": "S"
      },
      {
        "text": "mặc",
        "tag": "V"
      },
      {
        "text": "áo",
        "tag": "N"
      },
      {
        "text": "đỏ",
        "tag": "MOD"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3
      ]
    ],
    "translation": "She wears a red shirt.",
    "reviewed": true
  },
  {
    "id": "s14",
    "level": 1,
    "topic": "Đường phố",
    "tokens": [
      {
        "text": "Nhà tôi",
        "tag": "S"
      },
      {
        "text": "ở",
        "tag": "V"
      },
      {
        "text": "gần",
        "tag": "PREP"
      },
      {
        "text": "trường",
        "tag": "PLACE"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3
      ]
    ],
    "translation": "My house is near the school.",
    "reviewed": true
  },
  {
    "id": "s15",
    "level": 1,
    "topic": "Mua sắm",
    "tokens": [
      {
        "text": "Cái",
        "tag": "CLF"
      },
      {
        "text": "áo",
        "tag": "N"
      },
      {
        "text": "này",
        "tag": "DEM"
      },
      {
        "text": "bao nhiêu tiền",
        "tag": "QW"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3
      ]
    ],
    "translation": "How much is this shirt?",
    "reviewed": true
  },
  {
    "id": "s16",
    "level": 1,
    "topic": "Ăn uống",
    "tokens": [
      {
        "text": "Cho",
        "tag": "V"
      },
      {
        "text": "tôi",
        "tag": "O"
      },
      {
        "text": "một",
        "tag": "NUM"
      },
      {
        "text": "bát",
        "tag": "CLF"
      },
      {
        "text": "phở",
        "tag": "N"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3,
        4
      ]
    ],
    "translation": "Give me a bowl of phở.",
    "reviewed": true
  },
  {
    "id": "s17",
    "level": 2,
    "topic": "Chào hỏi",
    "tokens": [
      {
        "text": "Ông",
        "tag": "S"
      },
      {
        "text": "đi",
        "tag": "V"
      },
      {
        "text": "đâu",
        "tag": "QW"
      },
      {
        "text": "đấy",
        "tag": "Q"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3
      ]
    ],
    "translation": "Where are you going? (to an older man)",
    "reviewed": true
  },
  {
    "id": "s18",
    "level": 1,
    "topic": "Ăn uống",
    "tokens": [
      {
        "text": "Tôi",
        "tag": "S"
      },
      {
        "text": "thích",
        "tag": "V"
      },
      {
        "text": "ăn",
        "tag": "V"
      },
      {
        "text": "bún chả",
        "tag": "O"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3
      ]
    ],
    "translation": "I like eating bún chả.",
    "reviewed": true
  },
  {
    "id": "s19",
    "level": 1,
    "topic": "Gia đình",
    "tokens": [
      {
        "text": "Bố tôi",
        "tag": "S"
      },
      {
        "text": "là",
        "tag": "V"
      },
      {
        "text": "bác sĩ",
        "tag": "O"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2
      ]
    ],
    "translation": "My father is a doctor.",
    "reviewed": true
  },
  {
    "id": "s20",
    "level": 2,
    "topic": "Thời gian",
    "tokens": [
      {
        "text": "Tối nay",
        "tag": "TIME"
      },
      {
        "text": "chúng ta",
        "tag": "S"
      },
      {
        "text": "đi",
        "tag": "V"
      },
      {
        "text": "xem phim",
        "tag": "V"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3
      ],
      [
        1,
        0,
        2,
        3
      ]
    ],
    "translation": "Tonight we'll go see a movie.",
    "reviewed": true
  },
  {
    "id": "s21",
    "level": 2,
    "topic": "Học tập",
    "tokens": [
      {
        "text": "Em",
        "tag": "S"
      },
      {
        "text": "học",
        "tag": "V"
      },
      {
        "text": "ở",
        "tag": "PREP"
      },
      {
        "text": "trường nào",
        "tag": "QW"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3
      ]
    ],
    "translation": "Which school do you study at?",
    "reviewed": true
  },
  {
    "id": "s22",
    "level": 2,
    "topic": "Du lịch",
    "tokens": [
      {
        "text": "Tôi",
        "tag": "S"
      },
      {
        "text": "đã",
        "tag": "AUX"
      },
      {
        "text": "đến",
        "tag": "V"
      },
      {
        "text": "Hà Nội",
        "tag": "PLACE"
      },
      {
        "text": "hai",
        "tag": "NUM"
      },
      {
        "text": "lần",
        "tag": "N"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3,
        4,
        5
      ]
    ],
    "translation": "I have been to Hanoi twice.",
    "reviewed": true
  },
  {
    "id": "s23",
    "level": 1,
    "topic": "Thời gian",
    "tokens": [
      {
        "text": "Bây giờ",
        "tag": "TIME"
      },
      {
        "text": "là",
        "tag": "V"
      },
      {
        "text": "mấy giờ",
        "tag": "QW"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2
      ]
    ],
    "translation": "What time is it now?",
    "reviewed": true
  },
  {
    "id": "s24",
    "level": 2,
    "topic": "Thời gian",
    "tokens": [
      {
        "text": "Chúng tôi",
        "tag": "S"
      },
      {
        "text": "ăn tối",
        "tag": "V"
      },
      {
        "text": "lúc",
        "tag": "PREP"
      },
      {
        "text": "bảy giờ",
        "tag": "TIME"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3
      ],
      [
        2,
        3,
        0,
        1
      ]
    ],
    "translation": "We have dinner at seven.",
    "reviewed": true
  },
  {
    "id": "s25",
    "level": 1,
    "topic": "Thời tiết",
    "tokens": [
      {
        "text": "Trời",
        "tag": "S"
      },
      {
        "text": "đang",
        "tag": "AUX"
      },
      {
        "text": "mưa",
        "tag": "V"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2
      ]
    ],
    "translation": "It is raining.",
    "reviewed": true
  },
  {
    "id": "s26",
    "level": 1,
    "topic": "Thể thao",
    "tokens": [
      {
        "text": "Anh ấy",
        "tag": "S"
      },
      {
        "text": "chạy",
        "tag": "V"
      },
      {
        "text": "rất",
        "tag": "ADV"
      },
      {
        "text": "nhanh",
        "tag": "ADJ"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3
      ]
    ],
    "translation": "He runs very fast.",
    "reviewed": true
  },
  {
    "id": "s27",
    "level": 2,
    "topic": "Mua sắm",
    "tokens": [
      {
        "text": "Tôi",
        "tag": "S"
      },
      {
        "text": "muốn",
        "tag": "V"
      },
      {
        "text": "mua",
        "tag": "V"
      },
      {
        "text": "một",
        "tag": "NUM"
      },
      {
        "text": "cái",
        "tag": "CLF"
      },
      {
        "text": "mũ",
        "tag": "N"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3,
        4,
        5
      ]
    ],
    "translation": "I want to buy a hat.",
    "reviewed": true
  },
  {
    "id": "s28",
    "level": 2,
    "topic": "Gia đình",
    "tokens": [
      {
        "text": "Con",
        "tag": "CLF"
      },
      {
        "text": "chó",
        "tag": "N"
      },
      {
        "text": "đen",
        "tag": "MOD"
      },
      {
        "text": "đang",
        "tag": "AUX"
      },
      {
        "text": "ngủ",
        "tag": "V"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3,
        4
      ]
    ],
    "translation": "The black dog is sleeping.",
    "reviewed": true
  },
  {
    "id": "s29",
    "level": 2,
    "topic": "Du lịch",
    "tokens": [
      {
        "text": "Hà Nội",
        "tag": "S"
      },
      {
        "text": "có",
        "tag": "V"
      },
      {
        "text": "nhiều",
        "tag": "NUM"
      },
      {
        "text": "hồ",
        "tag": "N"
      },
      {
        "text": "đẹp",
        "tag": "MOD"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3,
        4
      ]
    ],
    "translation": "Hanoi has many beautiful lakes.",
    "reviewed": true
  },
  {
    "id": "s30",
    "level": 1,
    "topic": "Chào hỏi",
    "tokens": [
      {
        "text": "Em",
        "tag": "S"
      },
      {
        "text": "cảm ơn",
        "tag": "V"
      },
      {
        "text": "chị",
        "tag": "O"
      },
      {
        "text": "nhiều",
        "tag": "ADV"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3
      ]
    ],
    "translation": "Thank you very much (to an older woman).",
    "reviewed": true
  },
  {
    "id": "s31",
    "level": 1,
    "topic": "Đường phố",
    "tokens": [
      {
        "text": "Xin lỗi",
        "tag": "INTJ"
      },
      {
        "text": "nhà vệ sinh",
        "tag": "S"
      },
      {
        "text": "ở",
        "tag": "V"
      },
      {
        "text": "đâu",
        "tag": "QW"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3
      ]
    ],
    "translation": "Excuse me, where is the toilet?",
    "reviewed": true
  },
  {
    "id": "s32",
    "level": 1,
    "topic": "Chào hỏi",
    "tokens": [
      {
        "text": "Bạn",
        "tag": "S"
      },
      {
        "text": "đã",
        "tag": "AUX"
      },
      {
        "text": "ăn cơm",
        "tag": "V"
      },
      {
        "text": "chưa",
        "tag": "Q"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3
      ]
    ],
    "translation": "Have you eaten yet?",
    "reviewed": true
  },
  {
    "id": "s33",
    "level": 1,
    "topic": "Đường phố",
    "tokens": [
      {
        "text": "Tôi",
        "tag": "S"
      },
      {
        "text": "sống",
        "tag": "V"
      },
      {
        "text": "ở",
        "tag": "PREP"
      },
      {
        "text": "Sài Gòn",
        "tag": "PLACE"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3
      ]
    ],
    "translation": "I live in Saigon.",
    "reviewed": true
  },
  {
    "id": "s34",
    "level": 2,
    "topic": "Thời gian",
    "tokens": [
      {
        "text": "Mỗi sáng",
        "tag": "TIME"
      },
      {
        "text": "tôi",
        "tag": "S"
      },
      {
        "text": "uống",
        "tag": "V"
      },
      {
        "text": "trà",
        "tag": "O"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3
      ],
      [
        1,
        2,
        3,
        0
      ]
    ],
    "translation": "Every morning I drink tea.",
    "reviewed": true
  },
  {
    "id": "s35",
    "level": 1,
    "topic": "Mua sắm",
    "tokens": [
      {
        "text": "Chợ",
        "tag": "N"
      },
      {
        "text": "này",
        "tag": "DEM"
      },
      {
        "text": "rất",
        "tag": "ADV"
      },
      {
        "text": "đông",
        "tag": "ADJ"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3
      ]
    ],
    "translation": "This market is very crowded.",
    "reviewed": true
  },
  {
    "id": "s36",
    "level": 2,
    "topic": "Học tập",
    "tokens": [
      {
        "text": "Anh",
        "tag": "S"
      },
      {
        "text": "nói",
        "tag": "V"
      },
      {
        "text": "chậm",
        "tag": "ADJ"
      },
      {
        "text": "một chút",
        "tag": "ADV"
      },
      {
        "text": "được không",
        "tag": "Q"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3,
        4
      ]
    ],
    "translation": "Could you speak a bit more slowly?",
    "reviewed": true
  },
  {
    "id": "s37",
    "level": 1,
    "topic": "Học tập",
    "tokens": [
      {
        "text": "Tôi",
        "tag": "S"
      },
      {
        "text": "không",
        "tag": "NEG"
      },
      {
        "text": "hiểu",
        "tag": "V"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2
      ]
    ],
    "translation": "I don't understand.",
    "reviewed": true
  },
  {
    "id": "s38",
    "level": 2,
    "topic": "Học tập",
    "tokens": [
      {
        "text": "Cô giáo",
        "tag": "S"
      },
      {
        "text": "đang",
        "tag": "AUX"
      },
      {
        "text": "giảng",
        "tag": "V"
      },
      {
        "text": "bài",
        "tag": "O"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3
      ]
    ],
    "translation": "The teacher is teaching the lesson.",
    "reviewed": true
  },
  {
    "id": "s39",
    "level": 2,
    "topic": "Gia đình",
    "tokens": [
      {
        "text": "Bà tôi",
        "tag": "S"
      },
      {
        "text": "năm nay",
        "tag": "TIME"
      },
      {
        "text": "tám mươi",
        "tag": "NUM"
      },
      {
        "text": "tuổi",
        "tag": "N"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3
      ],
      [
        1,
        0,
        2,
        3
      ]
    ],
    "translation": "My grandmother is eighty this year.",
    "reviewed": true
  },
  {
    "id": "s40",
    "level": 2,
    "topic": "Đường phố",
    "tokens": [
      {
        "text": "Tôi",
        "tag": "S"
      },
      {
        "text": "đi",
        "tag": "V"
      },
      {
        "text": "làm",
        "tag": "V"
      },
      {
        "text": "bằng",
        "tag": "PREP"
      },
      {
        "text": "xe máy",
        "tag": "N"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3,
        4
      ]
    ],
    "translation": "I go to work by motorbike.",
    "reviewed": true
  },
  {
    "id": "s41",
    "level": 2,
    "topic": "Ăn uống",
    "tokens": [
      {
        "text": "Quả",
        "tag": "CLF"
      },
      {
        "text": "xoài",
        "tag": "N"
      },
      {
        "text": "này",
        "tag": "DEM"
      },
      {
        "text": "ngọt",
        "tag": "ADJ"
      },
      {
        "text": "lắm",
        "tag": "ADV"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3,
        4
      ]
    ],
    "translation": "This mango is very sweet.",
    "reviewed": true
  },
  {
    "id": "s42",
    "level": 2,
    "topic": "Đường phố",
    "tokens": [
      {
        "text": "Chúng ta",
        "tag": "S"
      },
      {
        "text": "gặp",
        "tag": "V"
      },
      {
        "text": "nhau",
        "tag": "O"
      },
      {
        "text": "ở",
        "tag": "PREP"
      },
      {
        "text": "đâu",
        "tag": "QW"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3,
        4
      ]
    ],
    "translation": "Where shall we meet?",
    "reviewed": true
  },
  {
    "id": "s43",
    "level": 2,
    "topic": "Công việc",
    "tokens": [
      {
        "text": "Anh trai tôi",
        "tag": "S"
      },
      {
        "text": "làm việc",
        "tag": "V"
      },
      {
        "text": "ở",
        "tag": "PREP"
      },
      {
        "text": "ngân hàng",
        "tag": "PLACE"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3
      ]
    ],
    "translation": "My older brother works at a bank.",
    "reviewed": true
  },
  {
    "id": "s44",
    "level": 1,
    "topic": "Mua sắm",
    "tokens": [
      {
        "text": "Em",
        "tag": "S"
      },
      {
        "text": "thích",
        "tag": "V"
      },
      {
        "text": "màu",
        "tag": "N"
      },
      {
        "text": "xanh",
        "tag": "MOD"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3
      ]
    ],
    "translation": "I like the colour blue.",
    "reviewed": true
  },
  {
    "id": "s45",
    "level": 2,
    "topic": "Thời gian",
    "tokens": [
      {
        "text": "Hôm qua",
        "tag": "TIME"
      },
      {
        "text": "tôi",
        "tag": "S"
      },
      {
        "text": "gặp",
        "tag": "V"
      },
      {
        "text": "bạn cũ",
        "tag": "O"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3
      ],
      [
        1,
        2,
        3,
        0
      ]
    ],
    "translation": "Yesterday I met an old friend.",
    "reviewed": true
  },
  {
    "id": "s46",
    "level": 2,
    "topic": "Du lịch",
    "tokens": [
      {
        "text": "Phòng",
        "tag": "N"
      },
      {
        "text": "này",
        "tag": "DEM"
      },
      {
        "text": "có",
        "tag": "V"
      },
      {
        "text": "điều hòa",
        "tag": "O"
      },
      {
        "text": "không",
        "tag": "Q"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3,
        4
      ]
    ],
    "translation": "Does this room have air conditioning?",
    "reviewed": true
  },
  {
    "id": "s47",
    "level": 1,
    "topic": "Du lịch",
    "tokens": [
      {
        "text": "Tôi",
        "tag": "S"
      },
      {
        "text": "đang",
        "tag": "AUX"
      },
      {
        "text": "tìm",
        "tag": "V"
      },
      {
        "text": "khách sạn",
        "tag": "O"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3
      ]
    ],
    "translation": "I am looking for a hotel.",
    "reviewed": true
  },
  {
    "id": "s48",
    "level": 1,
    "topic": "Ăn uống",
    "tokens": [
      {
        "text": "Món",
        "tag": "N"
      },
      {
        "text": "này",
        "tag": "DEM"
      },
      {
        "text": "cay",
        "tag": "ADJ"
      },
      {
        "text": "quá",
        "tag": "ADV"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3
      ]
    ],
    "translation": "This dish is too spicy.",
    "reviewed": true
  },
  {
    "id": "s49",
    "level": 2,
    "topic": "Mua sắm",
    "tokens": [
      {
        "text": "Chị",
        "tag": "S"
      },
      {
        "text": "bán",
        "tag": "V"
      },
      {
        "text": "cho",
        "tag": "PREP"
      },
      {
        "text": "em",
        "tag": "O"
      },
      {
        "text": "hai",
        "tag": "NUM"
      },
      {
        "text": "cân",
        "tag": "CLF"
      },
      {
        "text": "cam",
        "tag": "N"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3,
        4,
        5,
        6
      ]
    ],
    "translation": "Please sell me two kilos of oranges.",
    "reviewed": true
  },
  {
    "id": "s50",
    "level": 2,
    "topic": "Thời tiết",
    "tokens": [
      {
        "text": "Ngày mai",
        "tag": "TIME"
      },
      {
        "text": "trời",
        "tag": "S"
      },
      {
        "text": "có",
        "tag": "V"
      },
      {
        "text": "mưa",
        "tag": "V"
      },
      {
        "text": "không",
        "tag": "Q"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3,
        4
      ],
      [
        1,
        0,
        2,
        3,
        4
      ]
    ],
    "translation": "Will it rain tomorrow?",
    "reviewed": true
  },
  {
    "id": "s51",
    "level": 3,
    "topic": "Học tập",
    "tokens": [
      {
        "text": "Tôi",
        "tag": "S"
      },
      {
        "text": "học",
        "tag": "V"
      },
      {
        "text": "tiếng Việt",
        "tag": "O"
      },
      {
        "text": "được",
        "tag": "V"
      },
      {
        "text": "ba",
        "tag": "NUM"
      },
      {
        "text": "tháng",
        "tag": "N"
      },
      {
        "text": "rồi",
        "tag": "Q"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3,
        4,
        5,
        6
      ]
    ],
    "translation": "I have been learning Vietnamese for three months.",
    "reviewed": true
  },
  {
    "id": "s52",
    "level": 2,
    "topic": "Đường phố",
    "tokens": [
      {
        "text": "Ga tàu",
        "tag": "S"
      },
      {
        "text": "cách",
        "tag": "V"
      },
      {
        "text": "đây",
        "tag": "PLACE"
      },
      {
        "text": "bao xa",
        "tag": "QW"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3
      ]
    ],
    "translation": "How far is the train station from here?",
    "reviewed": true
  },
  {
    "id": "s53",
    "level": 2,
    "topic": "Chào hỏi",
    "tokens": [
      {
        "text": "Em",
        "tag": "S"
      },
      {
        "text": "rất",
        "tag": "ADV"
      },
      {
        "text": "vui",
        "tag": "ADJ"
      },
      {
        "text": "được",
        "tag": "V"
      },
      {
        "text": "gặp",
        "tag": "V"
      },
      {
        "text": "anh",
        "tag": "O"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3,
        4,
        5
      ]
    ],
    "translation": "I'm very happy to meet you.",
    "reviewed": true
  },
  {
    "id": "s54",
    "level": 2,
    "topic": "Mua sắm",
    "tokens": [
      {
        "text": "Cửa hàng",
        "tag": "S"
      },
      {
        "text": "mở cửa",
        "tag": "V"
      },
      {
        "text": "lúc",
        "tag": "PREP"
      },
      {
        "text": "tám giờ",
        "tag": "TIME"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3
      ],
      [
        2,
        3,
        0,
        1
      ]
    ],
    "translation": "The shop opens at eight.",
    "reviewed": true
  },
  {
    "id": "s55",
    "level": 2,
    "topic": "Công việc",
    "tokens": [
      {
        "text": "Tôi",
        "tag": "S"
      },
      {
        "text": "sẽ",
        "tag": "AUX"
      },
      {
        "text": "gọi",
        "tag": "V"
      },
      {
        "text": "lại",
        "tag": "ADV"
      },
      {
        "text": "cho",
        "tag": "PREP"
      },
      {
        "text": "bạn",
        "tag": "O"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3,
        4,
        5
      ]
    ],
    "translation": "I'll call you back.",
    "reviewed": true
  },
  {
    "id": "s56",
    "level": 2,
    "topic": "Gia đình",
    "tokens": [
      {
        "text": "Ông bà tôi",
        "tag": "S"
      },
      {
        "text": "sống",
        "tag": "V"
      },
      {
        "text": "ở",
        "tag": "PREP"
      },
      {
        "text": "quê",
        "tag": "PLACE"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3
      ]
    ],
    "translation": "My grandparents live in the countryside.",
    "reviewed": true
  },
  {
    "id": "s57",
    "level": 1,
    "topic": "Gia đình",
    "tokens": [
      {
        "text": "Bạn",
        "tag": "S"
      },
      {
        "text": "có",
        "tag": "V"
      },
      {
        "text": "anh chị em",
        "tag": "O"
      },
      {
        "text": "không",
        "tag": "Q"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3
      ]
    ],
    "translation": "Do you have siblings?",
    "reviewed": true
  },
  {
    "id": "s58",
    "level": 2,
    "topic": "Đường phố",
    "tokens": [
      {
        "text": "Chiếc",
        "tag": "CLF"
      },
      {
        "text": "xe",
        "tag": "N"
      },
      {
        "text": "này",
        "tag": "DEM"
      },
      {
        "text": "của",
        "tag": "PREP"
      },
      {
        "text": "ai",
        "tag": "QW"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3,
        4
      ]
    ],
    "translation": "Whose vehicle is this?",
    "reviewed": true
  },
  {
    "id": "s59",
    "level": 2,
    "topic": "Du lịch",
    "tokens": [
      {
        "text": "Tôi",
        "tag": "S"
      },
      {
        "text": "đã",
        "tag": "AUX"
      },
      {
        "text": "quên",
        "tag": "V"
      },
      {
        "text": "mang",
        "tag": "V"
      },
      {
        "text": "ô",
        "tag": "O"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3,
        4
      ]
    ],
    "translation": "I forgot to bring an umbrella.",
    "reviewed": true
  },
  {
    "id": "s60",
    "level": 1,
    "topic": "Chào hỏi",
    "tokens": [
      {
        "text": "Chúc",
        "tag": "V"
      },
      {
        "text": "bạn",
        "tag": "O"
      },
      {
        "text": "một",
        "tag": "NUM"
      },
      {
        "text": "ngày",
        "tag": "N"
      },
      {
        "text": "vui vẻ",
        "tag": "MOD"
      }
    ],
    "accepted": [
      [
        0,
        1,
        2,
        3,
        4
      ]
    ],
    "translation": "Have a nice day.",
    "reviewed": true
  }
];
