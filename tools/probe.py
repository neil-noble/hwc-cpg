import sys, zipfile, re
z = zipfile.ZipFile(sys.argv[1])
x = z.read('word/document.xml').decode('utf8')
i = x.find('M006 - Atropine') if 'M006 - Atropine' in x else x.find('Atropine')
seg = x[i:i+30000]
# show text with paragraph breaks
seg = re.sub(r'</w:p>', '\n', seg)
seg = re.sub(r'<w:tab/>', '\t', seg)
seg = re.sub(r'<w:sdt>', '[SDT]', seg)
seg = re.sub(r'<w:txbxContent>', '[TXBX]', seg)
seg = re.sub(r'<[^>]+>', '', seg)
print(seg[:4000])
print('----names----')
print([n for n in z.namelist() if 'media' in n][:80])
