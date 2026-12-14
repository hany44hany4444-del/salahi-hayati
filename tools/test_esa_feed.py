import unittest
from esa_feed import HEADER, clock, rows


def grid(*lines, header=HEADER):
    return '<table id="placeholder1_GridView1">'+''.join('<tr>'+''.join('<td>'+v+'</td>' for v in line)+'</tr>' for line in [header,*lines])+'</table>'


ROW = ['القاهرة','2026-12-13','تاريخ اختباري','٥:٩ ص','٦:٤٢ ص','١١:٤٩ ص','٢:٣٧ م','٤:٥٦ م','٦:١٩ م']


class ESATest(unittest.TestCase):
    def test_clock(self):
        self.assertEqual(clock('٥:٩ ص'),'05:09')
        self.assertEqual(clock('12:01 ص'),'00:01')
        self.assertEqual(clock('12:01 م'),'12:01')
        for bad in ['13:01 م','7:65 ص','7:01 PM','07:01','0:00 ص']:
            with self.assertRaises(ValueError): clock(bad)

    def test_exact_cairo_and_date(self):
        self.assertEqual(rows(grid(ROW),2026,12)['2026-12-13']['asr'],'14:37')
        self.assertEqual(rows(grid(ROW),2027,12),{})
        self.assertEqual(rows(grid(['الجيزة',*ROW[1:]]),2026,12),{})

    def test_reject_bad_source_shapes(self):
        for invalid in [grid(ROW,ROW), grid(ROW,header=HEADER[::-1]), grid([*ROW[:3],*ROW[3:][::-1]]), '<html>no grid</html>']:
            with self.assertRaises(ValueError): rows(invalid,2026,12)
        with self.assertRaises(ValueError): rows(grid(ROW),2026,12,complete=True)


if __name__=='__main__': unittest.main()
