import { describe, expect, it } from 'vitest'
import { markdownToPlainText, parseMarkdown } from '../src/lib/markdown'

describe('parseMarkdown', () => {
  it('strips markdown for compact conversation previews', () => {
    const text = markdownToPlainText([
      '## 1) สรุปผล',
      '**ยอดขาย:** ฿127,460',
      '- รายการหนึ่ง',
      '1. ขั้นตอนถัดไป',
    ].join('\n'))
    expect(text).toBe('1) สรุปผล ยอดขาย: ฿127,460 รายการหนึ่ง 1. ขั้นตอนถัดไป')
  })

  it('parses a table directly after a paragraph without a blank line', () => {
    const blocks = parseMarkdown([
      '**ข้อมูลที่มี:**',
      '| รายการ | ข้อมูล |',
      '|---|---|',
      '| ชื่อธุรกิจ | Hello Coffee |',
    ].join('\n'))

    expect(blocks.map((block) => block.type)).toEqual(['paragraph', 'table'])
    expect(blocks[1]).toMatchObject({
      type: 'table',
      rows: [[[{ text: 'ชื่อธุรกิจ' }], [{ text: 'Hello Coffee' }]]],
    })
  })
})
