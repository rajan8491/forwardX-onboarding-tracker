import express from 'express'
import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { MAX_FILE_BYTES, parseTxt } from '../src/modules/documents/document.service.js'
import { uploadDocument } from '../src/modules/documents/document.upload.js'

const file = (buffer, overrides = {}) => ({
  buffer, originalname: 'evidence.txt', mimetype: 'text/plain', ...overrides,
})

describe('TXT intake', () => {
  it('parses a UTF-8 BOM and preserves the numbered page and exact text', () => {
    const parsed = parseTxt(file(Buffer.from('\uFEFFName: Jaya Example\r\n')))
    expect(parsed).toEqual({
      mediaType: 'text/plain', sha256: expect.stringMatching(/^[a-f0-9]{64}$/),
      parseStatus: 'PARSED', pages: [{ page: 1, text: 'Name: Jaya Example\r\n' }],
    })
    expect(parseTxt(file(Buffer.from(' \n\t')))).toMatchObject({ parseStatus: 'UNREADABLE', pages: [] })
  })

  it.each([
    ['invalid UTF-8', Buffer.from([0xc0, 0xaf]), 'UNSUPPORTED_DOCUMENT'],
    ['binary control characters', Buffer.from('plain\0text'), 'UNSUPPORTED_DOCUMENT'],
    ['a PDF signature', Buffer.from('%PDF-1.7'), 'UNSUPPORTED_DOCUMENT'],
    ['a file over 2 MiB', Buffer.alloc(MAX_FILE_BYTES + 1), 'DOCUMENT_TOO_LARGE'],
    ['text over 20,000 characters', Buffer.from('x'.repeat(20001)), 'DOCUMENT_TOO_LARGE'],
  ])('rejects %s', (_case, buffer, code) => {
    expect(() => parseTxt(file(buffer))).toThrow(expect.objectContaining({ code }))
  })

  it('counts supplementary Unicode characters and checks the advertised format', () => {
    expect(parseTxt(file(Buffer.from('𐐀'.repeat(20000)))).parseStatus).toBe('PARSED')
    expect(() => parseTxt(file(Buffer.from('clean'), { originalname: 'evidence.pdf' })))
      .toThrow(expect.objectContaining({ code: 'UNSUPPORTED_DOCUMENT' }))
  })

  it('requires one file and a version and drops the raw file from the request', async () => {
    const app = express()
    app.post('/', uploadDocument, (req, res) => res.json({
      version: req.body.version, document: req.document, hasFile: 'file' in req,
    }))
    app.use((error, _req, res, _next) => {
      res.status(error.code === 'DOCUMENT_TOO_LARGE' ? 413 : 400).json({ code: error.code })
    })

    const valid = await request(app).post('/').field('version', '1')
      .attach('file', Buffer.from('Name: Jaya Example'), 'evidence.txt').expect(200)
    expect(valid.body).toMatchObject({
      version: 1, document: { parseStatus: 'PARSED', pages: [{ page: 1, text: 'Name: Jaya Example' }] }, hasFile: false,
    })
    await request(app).post('/').field('version', '1').field('version', '2')
      .attach('file', Buffer.from('data'), 'a.txt').expect(400)
    await request(app).post('/').field('version', '1')
      .attach('file', Buffer.from('data'), 'a.txt').attach('file', Buffer.from('data'), 'b.txt').expect(400)
    await request(app).post('/').field('version', '1')
      .attach('file', Buffer.alloc(MAX_FILE_BYTES + 1), 'big.txt').expect(413)
  })
})
