/**
 * A mail server for the browser journeys: it accepts every message over SMTP on port 2525 and
 * lists them as JSON on http://127.0.0.1:8097/mails, newest last.
 */
import { Buffer } from 'node:buffer';
import { createServer as http } from 'node:http';
import { createServer as tcp } from 'node:net';

const mails = [];

function decode(body) {
  // Quoted-printable, as mail servers send non-ASCII text.
  return body
    .replace(/=\r\n/g, '')
    .replace(/(?:=[0-9A-F]{2})+/g, (run) => Buffer.from(run.replace(/=/g, ''), 'hex').toString('utf8'));
}

function parse(data, recipients) {
  // A line that starts with a dot arrives with a second one (RFC 5321, 4.5.2).
  const message = data.replace(/\r\n\.\./g, '\r\n.');
  const [head = '', ...rest] = message.split('\r\n\r\n');
  const subject = /^Subject: (.*(?:\r\n[ \t].*)*)$/im.exec(head)?.[1] ?? '';
  const words = subject
    .replace(/\r\n[ \t]/g, ' ')
    // Space between two encoded words is not part of the text (RFC 2047, 6.2).
    .replace(/(\?=)\s+(=\?)/g, '$1$2')
    .replace(/=\?utf-8\?([QB])\?(.*?)\?=/gi, (_, kind, text) =>
      kind.toUpperCase() === 'B' ? Buffer.from(text, 'base64').toString('utf8') : decode(text.replace(/_/g, ' ')),
    );
  return { to: recipients, subject: words, text: decode(rest.join('\r\n\r\n')) };
}

tcp((socket) => {
  let buffer = '';
  let reading = false;
  let recipients = [];
  socket.write('220 fake-smtp\r\n');
  socket.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    for (;;) {
      if (reading) {
        const end = buffer.indexOf('\r\n.\r\n');
        if (end < 0) return;
        mails.push(parse(buffer.slice(0, end), recipients));
        buffer = buffer.slice(end + 5);
        reading = false;
        recipients = [];
        socket.write('250 queued\r\n');
        continue;
      }
      const at = buffer.indexOf('\r\n');
      if (at < 0) return;
      const line = buffer.slice(0, at);
      buffer = buffer.slice(at + 2);
      const verb = line.slice(0, 4).toUpperCase();
      if (verb === 'EHLO' || verb === 'HELO') socket.write('250 fake-smtp\r\n');
      else if (verb === 'RCPT') {
        recipients.push(/<([^>]+)>/.exec(line)?.[1] ?? '');
        socket.write('250 ok\r\n');
      } else if (verb === 'DATA') {
        reading = true;
        socket.write('354 go on\r\n');
      } else if (verb === 'QUIT') {
        socket.end('221 bye\r\n');
        return;
      } else socket.write('250 ok\r\n');
    }
  });
}).listen(2525, '127.0.0.1');

http((request, response) => {
  if (request.url?.startsWith('/mails')) {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify(mails));
    return;
  }
  response.writeHead(404).end();
}).listen(8097, '127.0.0.1');
