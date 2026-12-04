<?php
declare(strict_types=1);

/**
 * v3.3: checks the presiding official (អធិបតីភាព) read by the AI from a meeting invitation.
 * - keeps the honorific, name and position exactly as the AI copied them from the document; the name and position
 *   parts are kept only when they are found word for word inside the full text;
 * - never invents: with no presiding expression in the document the fields stay empty; a value taken from the
 *   document's own text layer (when the AI returned none) is marked uncertain so the user checks it;
 * - flags a presiding official that is also the signatory or one of the invited participants (the usual mix-ups).
 * Pure functions, no I/O, nothing logged.
 */
final class ChairCheck
{
    /** Expressions that introduce the presiding official (longest first). */
    public const INTRO = [
        'ក្រោមអធិបតីភាពដ៏ខ្ពង់ខ្ពស់', 'ក្រោមអធិបតីភាពដ៏ឧត្តុង្គឧត្តម', 'ក្រោមអធិបតីភាពដ៏ឧត្តមខ្ពង់ខ្ពស់', 'ក្រោមអធិបតីភាព',
        'ក្រោមការដឹកនាំ', 'ដឹកនាំដោយ', 'ប្រធានអង្គប្រជុំ', 'អធិបតីភាព', 'អធិបតី',
        'Presided over by', 'Chaired by', 'Chairperson', 'Chair',
    ];
    private const HONORIFICS = ['សម្តេចអគ្គមហាសេនាបតីតេជោ', 'សម្តេច', 'សម្ដេច', 'ឯកឧត្តមបណ្ឌិត', 'ឯកឧត្តម', 'លោកជំទាវបណ្ឌិត', 'លោកជំទាវ',
        'អ្នកឧកញ៉ា', 'ឧកញ៉ា', 'លោកស្រីបណ្ឌិត', 'លោកស្រី', 'លោកបណ្ឌិត', 'លោក', 'បណ្ឌិត', 'H.E.', 'Dr.', 'Dr', 'Mr.', 'Mr', 'Ms.', 'Ms', 'Mrs.', 'Mrs'];
    /** Labels that start the next row of an invitation table (end of the presiding official's text). */
    private const NEXT = ['កាលបរិច្ឆេទ', 'ទីកន្លែង', 'សម្លៀកបំពាក់', 'ម៉ោង', 'វេលា', 'នៅថ្ងៃ', 'ដែលនឹង', 'Date', 'Venue', 'Time'];

    /** Compact form for comparisons: no spaces, zero-width characters or punctuation, lower case. */
    public static function key(string $s): string
    {
        $s = preg_replace('/[\s\x{200B}-\x{200D}\x{FEFF}\x{00A0}.,:;៖។៕()\[\]«»"\'“”\-–—]+/u', '', $s) ?? '';
        return mb_strtolower($s);
    }

    /** The name without the honorific(s), compacted — what identifies the person. */
    public static function core(string $name): string
    {
        $k = self::key($name);
        $changed = true;
        while ($changed && $k !== '') {
            $changed = false;
            foreach (self::HONORIFICS as $h) {
                $hk = self::key($h);
                if ($hk !== '' && str_starts_with($k, $hk) && mb_strlen($k) > mb_strlen($hk)) {
                    $k = mb_substr($k, mb_strlen($hk));
                    $changed = true;
                    break;
                }
            }
        }
        return $k;
    }

    /** Remove an introducing expression or label punctuation the AI may have copied into the value. */
    public static function stripIntro(string $s): string
    {
        $s = trim($s);
        foreach (self::INTRO as $i) {
            if (mb_stripos($s, $i) === 0) {
                $s = trim(mb_substr($s, mb_strlen($i)));
                break;
            }
        }
        $s = preg_replace('/^(?:[៖:\-–—]\s*)+/u', '', $s) ?? $s;
        $s = preg_replace('/^របស់\s*/u', '', $s) ?? $s;
        return trim(preg_replace('/[។៕]+$/u', '', $s) ?? $s);
    }

    /** The presiding official printed in a text layer, or '' (first match only). */
    public static function fromText(string $text): array
    {
        if ($text === '') {
            return ['chair' => '', 'quote' => ''];
        }
        $intro = implode('|', array_map(static fn ($x) => preg_quote($x, '/'), self::INTRO));
        $next = implode('|', array_map(static fn ($x) => preg_quote($x, '/'), self::NEXT));
        // the expression, optional "ដ៏…" / "របស់" / "៖", then the value up to the end of the line, a full stop or the next label
        if (!preg_match('/(' . $intro . ')[^\S\n]*(?:[៖:]|របស់)?[^\S\n]*([^\n។៕]{3,240}?)(?=[^\S\n]*(?:\n|។|៕|$|(?:' . $next . ')))/u', $text, $m)) {
            return ['chair' => '', 'quote' => ''];
        }
        $val = self::stripIntro($m[2]);
        // a value that is only another label or punctuation is not a person
        if (self::core($val) === '' || mb_strlen(self::key($val)) < 3) {
            return ['chair' => '', 'quote' => ''];
        }
        return ['chair' => mb_substr($val, 0, 300), 'quote' => mb_substr(trim($m[0]), 0, 400)];
    }

    /**
     * @param array $e one event as returned by the model
     * @return array{chair:string,name:string,position:string,quote:string,warning:string,uncertain:bool}
     */
    public static function clean(array $e, string $signatory, string $text): array
    {
        $cut = static fn ($v, int $n): string => mb_substr(trim((string) $v), 0, $n);
        $chair = self::stripIntro($cut($e['chair'] ?? '', 300));
        $name = self::stripIntro($cut($e['chair_name'] ?? '', 200));
        $pos = $cut($e['chair_position'] ?? '', 250);
        $quote = $cut($e['chair_quote'] ?? '', 400);
        $unc = false;
        $warn = '';

        if ($chair === '' && $name !== '') {               // parts without the whole: rebuild from the printed parts
            $chair = trim($name . ' ' . $pos);
            $unc = true;
        }
        if ($chair === '') {                               // the AI found none: look in the document's own text only
            $t = self::fromText($text);
            if ($t['chair'] !== '') {
                return ['chair' => $t['chair'], 'name' => '', 'position' => '', 'quote' => $t['quote'], 'warning' => 'from_text', 'uncertain' => true];
            }
            return ['chair' => '', 'name' => '', 'position' => '', 'quote' => '', 'warning' => '', 'uncertain' => false];
        }
        // parts must be word for word inside the full value (exact honorific, name and position)
        $ck = self::key($chair);
        if ($name !== '' && !str_contains($ck, self::key($name))) {
            $name = '';
            $unc = true;
        }
        if ($pos !== '' && !str_contains($ck, self::key($pos))) {
            $pos = '';
            $unc = true;
        }
        if ($name === '' && $pos === '' && (($e['chair_name'] ?? '') !== '' || ($e['chair_position'] ?? '') !== '')) {
            $unc = true;
        }
        // the quote should contain an introducing expression; if not, the value may come from elsewhere in the letter
        if ($quote !== '') {
            $hasIntro = false;
            foreach (self::INTRO as $i) {
                if (mb_stripos($quote, $i) !== false) {
                    $hasIntro = true;
                    break;
                }
            }
            if (!$hasIntro) {
                $unc = true;
            }
        }
        // the usual mix-ups: the signatory, or an invited participant, given as the presiding official
        $who = self::core($name !== '' ? $name : $chair);
        $nameOnly = $name !== '' ? self::core($name) : '';
        $probe = $nameOnly !== '' ? $nameOnly : $who;
        if (mb_strlen($probe) >= 3) {
            $sig = self::core($signatory);
            if ($sig !== '' && (str_contains($sig, $probe) || ($nameOnly !== '' && str_contains($probe, $sig) && mb_strlen($sig) >= 3))) {
                $warn = 'signatory';
                $unc = true;
            } else {
                foreach ((array) ($e['participants'] ?? []) as $p) {
                    $pk = self::core((string) $p);
                    if ($pk !== '' && $nameOnly !== '' && str_contains($pk, $nameOnly)) {
                        $warn = 'participant';
                        $unc = true;
                        break;
                    }
                }
            }
        }
        return ['chair' => $chair, 'name' => $name, 'position' => $pos, 'quote' => $quote, 'warning' => $warn, 'uncertain' => $unc];
    }
}
