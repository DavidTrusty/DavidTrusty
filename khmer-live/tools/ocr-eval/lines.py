"""Ground-truth text for the synthetic OCR test set (Khmer and Thai).

Categories: sign = short sign text, menu = menu items with prices,
notice = street / hospital / government notices, sentence = running text
with many subscripts (coeng) and vowel signs, digits = Khmer/Thai or Latin digits.
"""

KHM = [
    # short sign text
    ("sign", "ហាងកាហ្វេ"),
    ("sign", "ភោជនីយដ្ឋាន"),
    ("sign", "មន្ទីរពេទ្យ"),
    ("sign", "ឱសថស្ថាន"),
    ("sign", "ផ្សារធំថ្មី"),
    ("sign", "ច្រកចេញ"),
    ("sign", "ច្រកចូល"),
    ("sign", "បង្គន់អនាម័យ"),
    ("sign", "ហាមជក់បារី"),
    ("sign", "សណ្ឋាគារ"),
    ("sign", "ធនាគារ"),
    ("sign", "ស្ថានីយ៍ឡានក្រុង"),
    # menu items with prices
    ("menu", "បាយឆា ៥០០០៛"),
    ("menu", "គុយទាវសាច់គោ ៨០០០៛"),
    ("menu", "កាហ្វេទឹកដោះគោទឹកកក ៣៥០០៛"),
    ("menu", "នំបញ្ចុក ៤០០០ រៀល"),
    ("menu", "ទឹកក្រូចឆ្មា 2500៛"),
    ("menu", "បាយសាច់ជ្រូក $1.50"),
    ("menu", "អាម៉ុកត្រី ១២០០០៛"),
    ("menu", "ទឹកសុទ្ធ ១ដប ១០០០៛"),
    # notices
    ("notice", "សូមរក្សាភាពស្ងប់ស្ងាត់"),
    ("notice", "ផ្លូវលេខ ២៧១"),
    ("notice", "ផ្លូវព្រះនរោត្តម"),
    ("notice", "បន្ទប់សង្គ្រោះបន្ទាន់"),
    ("notice", "ម៉ោងធ្វើការ ៧:៣០ - ១៧:០០"),
    ("notice", "ក្រសួងសុខាភិបាល"),
    ("notice", "ព្រះរាជាណាចក្រកម្ពុជា"),
    ("notice", "ជាតិ សាសនា ព្រះមហាក្សត្រ"),
    ("notice", "សូមកុំចតរថយន្តនៅទីនេះ"),
    ("notice", "ទូរស័ព្ទ ០១២ ៣៤៥ ៦៧៨"),
    ("notice", "ការិយាល័យច្រកចេញចូលតែមួយ"),
    ("notice", "សូមលាងដៃមុនពេលចូល"),
    # sentences with coeng / vowel signs
    ("sentence", "ខ្ញុំចង់ទៅផ្សារនៅថ្ងៃស្អែក"),
    ("sentence", "សិស្សានុសិស្សត្រូវស្លៀកពាក់ឯកសណ្ឋាន"),
    ("sentence", "ការប្រជុំនឹងចាប់ផ្តើមនៅម៉ោងប្រាំបួនព្រឹក"),
    ("sentence", "ស្ត្រីវ័យក្មេងកំពុងញ៉ាំអាហារពេលល្ងាច"),
    ("sentence", "ព្រះអាទិត្យរះពីទិសខាងកើត"),
    ("sentence", "តម្លៃសំបុត្រ ២០០០០ រៀល ក្នុងម្នាក់"),
    ("sentence", "សូមអរគុណច្រើនសម្រាប់ជំនួយរបស់អ្នក"),
    ("digits", "ឆ្នាំ២០២៦ ខែធ្នូ ថ្ងៃទី១១"),
]

THA = [
    ("sign", "ร้านกาแฟ"),
    ("sign", "โรงพยาบาล"),
    ("sign", "ร้านขายยา"),
    ("sign", "ทางออก"),
    ("sign", "ทางเข้า"),
    ("sign", "ห้องน้ำ"),
    ("sign", "ห้ามสูบบุหรี่"),
    ("sign", "โรงแรม"),
    ("sign", "ธนาคารกรุงเทพ"),
    ("sign", "สถานีรถไฟ"),
    ("menu", "ข้าวผัดกุ้ง ๖๐ บาท"),
    ("menu", "ต้มยำกุ้ง 120 บาท"),
    ("menu", "ผัดไทย ๕๐ บาท"),
    ("menu", "กาแฟเย็น 45 บาท"),
    ("menu", "น้ำเปล่า ๑๐ บาท"),
    ("menu", "ส้มตำไทย 40 บาท"),
    ("notice", "ถนนสุขุมวิท ซอย ๑๑"),
    ("notice", "ห้องฉุกเฉิน"),
    ("notice", "เวลาทำการ 08:30 - 16:30 น."),
    ("notice", "กรุณาถอดรองเท้าก่อนเข้า"),
    ("notice", "ห้ามจอดรถทุกชนิด"),
    ("digits", "โทร ๐๒ ๑๒๓ ๔๕๖๗"),
    ("sentence", "ฉันอยากไปตลาดพรุ่งนี้เช้า"),
    ("sentence", "ขอบคุณมากสำหรับความช่วยเหลือ"),
    ("sentence", "ประตูจะปิดเวลาสี่ทุ่มตรง"),
]

FONTS = {
    "khm": {
        "battambang": "/usr/share/fonts/truetype/ttf-khmeros/KhmerOSbattambang.ttf",
        "siemreap": "/usr/share/fonts/truetype/ttf-khmeros/KhmerOSsiemreap.ttf",
        "notosans-bold": "/usr/share/fonts/truetype/noto/NotoSansKhmer-Bold.ttf",
        # decorative Muol style, very common on Cambodian shop and government signs
        "muollight": "/usr/share/fonts/truetype/ttf-khmeros/KhmerOSmuollight.ttf",
    },
    "tha": {
        "notosans": "/usr/share/fonts/truetype/noto/NotoSansThai-Regular.ttf",
        "loma": "/usr/share/fonts/opentype/tlwg/Loma.otf",
        "kinnari": "/usr/share/fonts/truetype/tlwg/Kinnari.ttf",
        "notosans-bold": "/usr/share/fonts/truetype/noto/NotoSansThai-Bold.ttf",
    },
}

SIZES = [24, 36, 56]  # font size in pixels

VARIANTS = ["clean", "rotate", "perspective", "blur", "noise", "jpeg60",
            "shadow", "lowcontrast", "textured", "camera"]
