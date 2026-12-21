from decimal import Decimal

from django.core.management.base import BaseCommand

from pos.models import Branch, BranchStock, Category, Customer, Product, Supplier, User


class Command(BaseCommand):
    help = 'Seed JJ Fresh demo data'

    def handle(self, *args, **options):
        masindi, _ = Branch.objects.get_or_create(name='Masindi Shop')
        iganga, _ = Branch.objects.get_or_create(name='Iganga Shop')

        for name in ['General', 'Bottles', 'Tins', 'Kaveras', 'Drinks', 'Others']:
            Category.objects.get_or_create(name=name)

        supplier, _ = Supplier.objects.get_or_create(name='JJ Fresh HQ Supplier')

        User.objects.filter(username='jerry').delete()
        jerry = User.objects.create_user(username='jerry', password='1234', first_name='Jerry', role='admin', is_staff=True, is_superuser=True)
        User.objects.filter(username='juliet').delete()
        User.objects.create_user(username='juliet', password='1234', first_name='Juliet', role='admin', is_staff=True)
        User.objects.filter(username='sarah').delete()
        User.objects.create_user(username='sarah', password='1234', first_name='Sarah', role='cashier', branch=masindi)
        User.objects.filter(username='peter').delete()
        User.objects.create_user(username='peter', password='1234', first_name='Peter', role='cashier', branch=iganga)

        products = [
            ('Bleach 5L', 'SKU-001', 'General', '15000', '22000'),
            ('Plastic Bottle 1L', 'SKU-002', 'Bottles', '2500', '4000'),
            ('Kavera Small', 'SKU-003', 'Kaveras', '50', '100'),
            ('Coca-Cola 500ml', 'SKU-004', 'Drinks', '1500', '2000'),
        ]
        for name, sku, category_name, buying, selling in products:
            category = Category.objects.get(name=category_name)
            product, _ = Product.objects.get_or_create(
                sku=sku,
                defaults={
                    'name': name,
                    'category': category,
                    'supplier': supplier,
                    'buying_price': Decimal(buying),
                    'selling_price': Decimal(selling),
                    'minimum_stock': Decimal('10'),
                },
            )
            BranchStock.objects.get_or_create(product=product, branch=masindi, defaults={'quantity': Decimal('100')})
            BranchStock.objects.get_or_create(product=product, branch=iganga, defaults={'quantity': Decimal('80')})

        Customer.objects.get_or_create(name='Walk-in Customer', phone='N/A')
        Customer.objects.get_or_create(name='Grace Namukasa', phone='+256 781 123456')
        Customer.objects.get_or_create(name='Patricia Akello', phone='+256 783 345678')

        self.stdout.write(self.style.SUCCESS('Demo data seeded. Admin user: jerry / 1234'))