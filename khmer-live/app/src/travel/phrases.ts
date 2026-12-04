/**
 * Travel phrase book: what a Khmer-speaking traveller most often needs to say. The Khmer text is
 * the source; translations are made on demand by the server (never pre-written here, so no
 * unverified foreign text ships with the app) and then cached on the device for offline use.
 */
export type TravelCat = 'hotel' | 'airport' | 'restaurant' | 'shopping' | 'transport' | 'directions' | 'daily';

export const PHRASES: Record<TravelCat, { km: string; en: string }[]> = {
  daily: [
    { km: 'សួស្តី', en: 'Hello' },
    { km: 'អរគុណច្រើន', en: 'Thank you very much' },
    { km: 'សូមទោស', en: 'Excuse me / sorry' },
    { km: 'ខ្ញុំមិនចេះភាសារបស់អ្នកទេ', en: "I don't speak your language" },
    { km: 'សូមនិយាយយឺតៗ', en: 'Please speak slowly' },
    { km: 'ខ្ញុំត្រូវការជំនួយ', en: 'I need help' },
    { km: 'បន្ទប់ទឹកនៅឯណា?', en: 'Where is the toilet?' },
  ],
  hotel: [
    { km: 'ខ្ញុំបានកក់បន្ទប់រួចហើយ', en: 'I have a reservation' },
    { km: 'ម៉ោងប៉ុន្មានចាកចេញពីបន្ទប់?', en: 'What time is check-out?' },
    { km: 'តើមាន Wi-Fi ទេ? លេខសម្ងាត់អ្វី?', en: 'Is there Wi-Fi? What is the password?' },
    { km: 'ម៉ាស៊ីនត្រជាក់មិនដំណើរការ', en: 'The air conditioning does not work' },
    { km: 'សូមហៅតាក់ស៊ីឲ្យខ្ញុំ', en: 'Please call a taxi for me' },
  ],
  airport: [
    { km: 'កន្លែងចុះឈ្មោះជើងហោះហើរនៅឯណា?', en: 'Where is check-in?' },
    { km: 'ច្រកចេញលេខប៉ុន្មាន?', en: 'Which gate?' },
    { km: 'វ៉ាលីរបស់ខ្ញុំបាត់', en: 'My luggage is lost' },
    { km: 'ជើងហោះហើរនេះយឺតទេ?', en: 'Is this flight delayed?' },
  ],
  restaurant: [
    { km: 'សូមមើលម៉ឺនុយ', en: 'The menu, please' },
    { km: 'ខ្ញុំមិនញ៉ាំសាច់ជ្រូកទេ', en: "I don't eat pork" },
    { km: 'កុំដាក់ហឹរ', en: 'Not spicy, please' },
    { km: 'ខ្ញុំអាឡែហ្ស៊ីនឹងសណ្តែកដី', en: 'I am allergic to peanuts' },
    { km: 'សូមគិតលុយ', en: 'The bill, please' },
  ],
  shopping: [
    { km: 'នេះថ្លៃប៉ុន្មាន?', en: 'How much is this?' },
    { km: 'ចុះថោកបន្តិចបានទេ?', en: 'Can you lower the price?' },
    { km: 'អាចបង់ដោយកាតបានទេ?', en: 'Can I pay by card?' },
    { km: 'មានទំហំធំជាងនេះទេ?', en: 'Do you have a bigger size?' },
  ],
  transport: [
    { km: 'សូមជូនខ្ញុំទៅអាសយដ្ឋាននេះ', en: 'Please take me to this address' },
    { km: 'ទៅទីនោះអស់ប៉ុន្មាន?', en: 'How much to go there?' },
    { km: 'សូមឈប់នៅទីនេះ', en: 'Please stop here' },
    { km: 'ស្ថានីយ៍រថភ្លើងនៅឯណា?', en: 'Where is the train station?' },
  ],
  directions: [
    { km: 'ខ្ញុំវង្វេងផ្លូវ', en: 'I am lost' },
    { km: 'ទៅទីនេះយ៉ាងដូចម្តេច?', en: 'How do I get here?' },
    { km: 'នៅឆ្ងាយទេ?', en: 'Is it far?' },
    { km: 'មន្ទីរពេទ្យនៅជិតបំផុតនៅឯណា?', en: 'Where is the nearest hospital?' },
    { km: 'ស្ថានទូតកម្ពុជានៅឯណា?', en: 'Where is the Cambodian embassy?' },
  ],
};

/** Cache key for one translated phrase (stored encrypted via Library records, so it works offline). */
export const phraseKey = (km: string, lang: string) => `travel:${lang}:${km}`;
